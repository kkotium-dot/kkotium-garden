// scripts/sync-shipping-from-store.ts
// ============================================================================
// PAR-1 (2026-12-13) — re-sync the app DB's shipping fields from the store.
// Reads every published product's delivery settings (GET origin-products, the
// same lookup as scripts/audit-shipping.ts, 2 RPS queue + 429 backoff) and
// plans the DB values the store implies (src/lib/shipping/shipping-drift.ts).
// Writes ONLY shipping_fee_type, shippingFee, freeShippingThreshold, and only
// with --go --confirm, after a backup JSON. Never writes to the store.
// Quantity-based store shipping (UNIT/RANGE_QUANTITY_PAID) stays 'paid'.
//
//   npx tsx scripts/sync-shipping-from-store.ts              # dry-run table
//   npx tsx scripts/sync-shipping-from-store.ts --limit 5    # first 5 only
//   npx tsx scripts/sync-shipping-from-store.ts --go --confirm
//   npx tsx scripts/sync-shipping-from-store.ts --restore <backup> --confirm
// Margins are NOT recalculated here: run recalc-stored-margin.ts (dry-run) after.
// ============================================================================

import { loadEnvConfig } from '@next/env';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

interface PlanRow {
  id: string;
  name: string;
  naverProductId: string;
  storeType: string | null;
  before: { shipping_fee_type: string | null; shippingFee: number | null; freeShippingThreshold: number | null };
  change: { shipping_fee_type?: string; shippingFee?: number; freeShippingThreshold?: number | null };
}

const krw = (n: unknown) => (n == null ? '-' : `${Number(n).toLocaleString('ko-KR')}`);

async function main() {
  const args = process.argv.slice(2);
  const go = args.includes('--go');
  const confirm = args.includes('--confirm');
  const ri = args.indexOf('--restore');
  const li = args.indexOf('--limit');
  const limit = li >= 0 ? Math.max(1, Number(args[li + 1]) || 1) : null;

  const { prisma } = await import('../src/lib/prisma');

  if (ri >= 0) {
    const file = args[ri + 1];
    const backup = JSON.parse(readFileSync(file, 'utf-8')) as { rows: PlanRow[] };
    console.log(`[sync-shipping] restore ${backup.rows.length} rows from ${file}${confirm ? '' : ' (dry-run: add --confirm)'}`);
    if (confirm) {
      for (const r of backup.rows) await prisma.product.update({ where: { id: r.id }, data: r.before });
      console.log('restored.');
    }
    await prisma.$disconnect();
    return;
  }

  const { getProduct } = await import('../src/lib/naver/api-client');
  const { readStoreDelivery, planShippingSync } = await import('../src/lib/shipping/shipping-drift');

  const products = await prisma.product.findMany({
    where: { naverProductId: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, naverProductId: true, shipping_fee_type: true, shippingFee: true, freeShippingThreshold: true },
    ...(limit ? { take: limit } : {}),
  });
  console.log(`[sync-shipping] mode = ${go && confirm ? 'GO' : 'dry-run'} · 발행 상품 ${products.length}${limit ? ` (--limit ${limit})` : ''}`);

  const plan: PlanRow[] = [];
  const failed: string[] = [];
  const kinds = new Map<string, number>();
  let ipBlocked = 0;
  for (const p of products) {
    try {
      const store = readStoreDelivery(await getProduct(p.naverProductId!));
      if (!store) { failed.push(`${p.id} no deliveryInfo`); continue; }
      kinds.set(store.feeType ?? 'null', (kinds.get(store.feeType ?? 'null') ?? 0) + 1);
      const before = { shipping_fee_type: p.shipping_fee_type, shippingFee: p.shippingFee, freeShippingThreshold: p.freeShippingThreshold };
      const change = planShippingSync(before, store);
      if (Object.keys(change).length) plan.push({ id: p.id, name: p.name, naverProductId: p.naverProductId!, storeType: store.feeType, before, change });
      ipBlocked = 0;
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 160);
      failed.push(`${p.id} ${msg}`);
      if (/IP_NOT_ALLOWED|허용되지 않은 IP|HTTP 403/.test(msg) && ++ipBlocked >= 3) {
        console.log('  스토어가 이 IP를 막고 있어 멈춥니다(GW.IP_NOT_ALLOWED). 아무것도 쓰지 않았습니다.');
        await prisma.$disconnect();
        process.exit(2);
      }
    }
  }

  console.log(`조회 실패 ${failed.length}${failed.length ? ` — 예: ${failed.slice(0, 3).join(' | ')}` : ''}`);
  console.log(`스토어 배송비 유형: ${Array.from(kinds.entries()).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  console.log(`바뀔 상품 ${plan.length}`);
  console.log('  유형(전→후) | 배송비(전→후) | 무료 기준(전→후) | 스토어 | 상품');
  for (const r of plan) {
    const c = r.change;
    console.log(`  ${r.before.shipping_fee_type}${c.shipping_fee_type ? `→${c.shipping_fee_type}` : ''} | ${krw(r.before.shippingFee)}${c.shippingFee != null ? `→${krw(c.shippingFee)}` : ''} | ${krw(r.before.freeShippingThreshold)}${'freeShippingThreshold' in c ? `→${krw(c.freeShippingThreshold)}` : ''} | ${r.storeType} | ${r.name.slice(0, 30)}`);
  }

  if (!(go && confirm)) {
    console.log('\ndry-run: 아무것도 바꾸지 않았습니다. 적용은 --go --confirm.');
    await prisma.$disconnect();
    return;
  }
  if (plan.length === 0) { console.log('바뀔 것이 없습니다.'); await prisma.$disconnect(); return; }

  const dir = join(process.cwd(), 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `sync-shipping-${new Date().toISOString().replace(/[:.]/g, '-')}.json.backup`);
  writeFileSync(file, JSON.stringify({ script: 'sync-shipping-from-store', createdAt: new Date().toISOString(), rows: plan }, null, 2), 'utf-8');
  console.log(`백업: ${file}`);
  for (const r of plan) await prisma.product.update({ where: { id: r.id }, data: r.change });
  console.log(`갱신 ${plan.length}개 (shipping_fee_type·shippingFee·freeShippingThreshold만). 되돌리기: --restore ${file} --confirm`);
  console.log('마진은 다시 계산하지 않았습니다: recalc-stored-margin.ts dry-run으로 확인.');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('[sync-shipping] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
