// scripts/audit-shipping.ts
// ============================================================================
// MF-2 A (2026-12-13) — READ-ONLY shipping audit. For every published product
// (naverProductId set) it reads the store's real delivery settings with
// GET /v2/products/origin-products/{no} and compares them with the app DB:
//   - store deliveryFeeType / baseFee / freeConditionalAmount / bundle group
//   - Product.shipping_fee_type (what the margin engine reads), shippingFee
//   - the linked shipping recipe (shipping_templates: shipping_type code, fee,
//     free threshold) — e.g. 'DMM_HIV_조건부_30000' with shipping_type 1
//
// No writes anywhere: no DB update, no store PUT/POST. Naver calls go through
// naverRequest (global 2 RPS queue + 429 backoff, api-client.ts). The full
// per-product result is written to backups/audit-shipping-<ts>.json.backup
// (gitignored) for the DB sync step (MF-2 B), which needs a GO first.
//
// Run from the repo root (reads .env / .env.local there; ENV_DIR overrides):
//   npx tsx scripts/audit-shipping.ts             # all published products
//   npx tsx scripts/audit-shipping.ts --limit 5   # first 5 only (smoke test)
//   npx tsx scripts/audit-shipping.ts --db-only   # no Naver call: recipe <-> DB only
// ============================================================================

import { loadEnvConfig } from '@next/env';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

type Kind = 'paid' | 'free' | 'conditional' | 'quantity' | 'unknown';

interface StoreDelivery {
  feeType: string | null;      // raw deliveryFeeType
  kind: Kind;
  baseFee: number | null;
  freeConditionalAmount: number | null;
  payType: string | null;
  bundleUsable: boolean | null;
  bundleGroupId: number | null;
  returnFee: number | null;
  exchangeFee: number | null;
  company: string | null;
}

interface AuditRow {
  id: string;
  name: string;
  naverProductId: string;
  salePrice: number;
  dbType: string | null;
  dbKind: Kind;
  dbShippingFee: number | null;
  recipe: null | { name: string; code: string; shippingType: number; shippingFee: number; freeThreshold: number | null; kind: Kind };
  store: StoreDelivery | null;
  error: string | null;
  mismatch: string[];
}

const storeKind = (t: string | null | undefined): Kind => {
  switch (String(t ?? '').toUpperCase()) {
    case 'PAID': return 'paid';
    case 'FREE': return 'free';
    case 'CONDITIONAL_FREE': return 'conditional';
    case 'UNIT_QUANTITY_PAID':
    case 'RANGE_QUANTITY_PAID':
    case 'QUANTITY_BASED': return 'quantity';
    default: return 'unknown';
  }
};

const numOrNull = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? null : n;
};

function readStore(raw: any): StoreDelivery | null {
  const d = raw?.originProduct?.deliveryInfo;
  if (!d) return null;
  const fee = d.deliveryFee ?? {};
  const claim = d.claimDeliveryInfo ?? {};
  return {
    feeType: fee.deliveryFeeType ?? null,
    kind: storeKind(fee.deliveryFeeType),
    baseFee: numOrNull(fee.baseFee),
    freeConditionalAmount: numOrNull(fee.freeConditionalAmount),
    payType: fee.deliveryFeePayType ?? null,
    bundleUsable: typeof d.deliveryBundleGroupUsable === 'boolean' ? d.deliveryBundleGroupUsable : null,
    bundleGroupId: numOrNull(d.deliveryBundleGroupId),
    returnFee: numOrNull(claim.returnDeliveryFee),
    exchangeFee: numOrNull(claim.exchangeDeliveryFee),
    company: d.deliveryCompany ?? null,
  };
}

const krw = (n: number | null | undefined) => (n == null ? '-' : `${n.toLocaleString('ko-KR')}원`);

async function main() {
  const args = process.argv.slice(2);
  const li = args.indexOf('--limit');
  const limit = li >= 0 ? Math.max(1, Number(args[li + 1]) || 1) : null;
  const dbOnly = args.includes('--db-only');

  const { prisma } = await import('../src/lib/prisma');
  const { getProduct } = await import('../src/lib/naver/api-client');
  const { normalizeShippingFeeType } = await import('../src/lib/products/product-margin');
  const { deriveShippingFeeKind } = await import('../src/lib/shipping/shipping-fee-kind');

  const recipeKind = (t: { shippingType: number; shippingFee: number; freeThreshold: number | null }): Kind => {
    const k = deriveShippingFeeKind(t);
    return k === 'FREE' ? 'free' : k === 'CONDITIONAL_FREE' ? 'conditional' : 'paid';
  };
  const codeKind = (code: number): Kind => (code === 4 ? 'free' : code === 3 ? 'conditional' : code === 1 ? 'paid' : 'unknown');

  const products = await prisma.product.findMany({
    where: { naverProductId: { not: null } },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, name: true, naverProductId: true, salePrice: true,
      shipping_fee_type: true, shippingFee: true,
      shipping_templates: { select: { name: true, code: true, shippingType: true, shippingFee: true, freeThreshold: true } },
    },
    ...(limit ? { take: limit } : {}),
  });
  const templates = await prisma.shippingTemplate.findMany({
    select: { id: true, name: true, code: true, shippingType: true, shippingFee: true, freeThreshold: true, naverTemplateNo: true, active: true, _count: { select: { Product: true } } },
  });

  console.log(`[audit-shipping] READ ONLY${dbOnly ? ' · --db-only (스토어 조회 없음)' : ''} · 발행 상품 ${products.length}${limit ? ` (--limit ${limit})` : ''} · 배송 레시피 ${templates.length}`);
  const t0 = Date.now();
  const rows: AuditRow[] = [];
  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    const dbKind: Kind = normalizeShippingFeeType(p.shipping_fee_type) ?? 'unknown';
    const r = p.shipping_templates;
    const row: AuditRow = {
      id: p.id, name: p.name, naverProductId: p.naverProductId!, salePrice: p.salePrice,
      dbType: p.shipping_fee_type, dbKind, dbShippingFee: p.shippingFee,
      recipe: r ? { ...r, kind: recipeKind(r) } : null,
      store: null, error: null, mismatch: [],
    };
    if (dbOnly) {
      row.error = 'skipped (--db-only)';
    } else {
      try {
        row.store = readStore(await getProduct(p.naverProductId!));
        if (!row.store) row.error = 'no deliveryInfo in response';
      } catch (e) {
        row.error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      }
      // Stop early when the store refuses this IP: every further call fails too.
      if (row.error && /IP_NOT_ALLOWED|허용되지 않은 IP/.test(row.error) && rows.length >= 2
        && rows.slice(-2).every((x) => x.error && /IP_NOT_ALLOWED|허용되지 않은 IP|HTTP 403|HTTP 500/.test(x.error))) {
        console.log('  스토어가 이 IP를 막고 있어 조회를 멈춥니다(GW.IP_NOT_ALLOWED). 등록 IP 확인 후 다시 실행.');
        rows.push(row);
        break;
      }
    }
    if (row.store) {
      if (row.store.kind !== dbKind) row.mismatch.push(`store ${row.store.kind} ≠ db ${dbKind}`);
      if (row.store.kind !== 'free' && row.store.baseFee != null && p.shippingFee != null && row.store.baseFee !== p.shippingFee) {
        row.mismatch.push(`baseFee ${row.store.baseFee} ≠ db ${p.shippingFee}`);
      }
      if (row.recipe && row.recipe.kind !== row.store.kind) row.mismatch.push(`recipe ${row.recipe.kind} ≠ store ${row.store.kind}`);
    }
    if (row.recipe && row.recipe.kind !== dbKind) row.mismatch.push(`recipe ${row.recipe.kind} ≠ db ${dbKind}`);
    rows.push(row);
    if ((i + 1) % 25 === 0) console.log(`  ... ${i + 1}/${products.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }

  const ok = rows.filter((r) => r.store);
  const failed = rows.filter((r) => !r.store);
  const count = <T,>(xs: T[], key: (x: T) => string) => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · ');
  };

  console.log(`\n조회 성공 ${ok.length} · 실패 ${failed.length} · ${Math.round((Date.now() - t0) / 1000)}초`);
  if (failed.length) console.log(`  실패 사유: ${count(failed, (r) => (r.error ?? '').replace(/\d{5,}/g, 'N').slice(0, 80))}`);
  console.log(`스토어 배송비 유형: ${count(ok, (r) => r.store!.feeType ?? 'null')}`);
  console.log(`스토어 기본 배송비: ${count(ok.filter((r) => r.store!.kind !== 'free'), (r) => krw(r.store!.baseFee))}`);
  const cond = ok.filter((r) => r.store!.kind === 'conditional');
  if (cond.length) console.log(`조건부 무료 기준: ${count(cond, (r) => krw(r.store!.freeConditionalAmount))}`);
  console.log(`묶음배송 그룹 사용: ${count(ok, (r) => String(r.store!.bundleUsable))}`);
  console.log(`DB shipping_fee_type: ${count(rows, (r) => r.dbType ?? 'null')}`);

  const mism = rows.filter((r) => r.mismatch.length);
  console.log(`\n불일치 ${mism.length}개 (유형별: ${count(mism.flatMap((r) => r.mismatch.map((m) => ({ m }))), (x) => x.m.replace(/\d+/g, 'N'))})`);
  for (const r of mism.slice(0, 40)) {
    console.log(`  ${r.mismatch.join(' / ')} | 스토어 ${r.store?.feeType ?? '-'} ${krw(r.store?.baseFee)} 기준 ${krw(r.store?.freeConditionalAmount)} | DB ${r.dbType} ${krw(r.dbShippingFee)}${r.recipe ? ` | 레시피 ${r.recipe.name}(code ${r.recipe.shippingType})` : ''} | ${r.name.slice(0, 30)}`);
  }

  console.log('\n배송 레시피별');
  for (const t of templates) {
    const linked = rows.filter((r) => r.recipe?.code === t.code);
    const kinds = count(linked.filter((r) => r.store), (r) => r.store!.feeType ?? 'null');
    const nameSays = /조건부/.test(t.name) ? 'conditional' : /무료/.test(t.name) ? 'free' : /유료/.test(t.name) ? 'paid' : '?';
    const ck = codeKind(t.shippingType);
    console.log(`  ${t.name} | code ${t.shippingType}(${ck}) · 이름 ${nameSays} · 금액판정 ${recipeKind(t)} · 배송비 ${krw(t.shippingFee)} · 기준 ${krw(t.freeThreshold)} · 네이버번호 ${t.naverTemplateNo ?? '-'} · 연결 ${t._count.Product}(발행 조회 ${linked.length}: ${kinds || '-'})${ck !== nameSays && nameSays !== '?' ? '  ⚠ 이름≠코드' : ''}`);
  }

  const dir = join(process.cwd(), 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `audit-shipping-${new Date().toISOString().replace(/[:.]/g, '-')}.json.backup`);
  writeFileSync(file, JSON.stringify({ script: 'audit-shipping', createdAt: new Date().toISOString(), rows, templates }, null, 2), 'utf-8');
  console.log(`\n상세 결과: ${file}`);
  console.log('읽기 전용 — DB·스토어에 아무것도 쓰지 않았습니다.');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('[audit-shipping] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
