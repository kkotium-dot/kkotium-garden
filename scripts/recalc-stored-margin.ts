// scripts/recalc-stored-margin.ts
// ============================================================================
// AD (2026-12-12, D-MARGIN-1) — recompute the stored Product.margin (%) with
// the single rule after AB: storedMarginPct(supplierPrice, salePrice,
// shipping, seller-grade rates incl. VAT).
// MARGIN-FIX (2026-12-12): shipping = who pays it (product-margin.ts
// sellerShippingCost). 'paid' (buyer pays) -> supplierShippingFee - shippingFee
// + order-mgmt fee on the shippingFee; 'free' -> supplierShippingFee in full.
// The first run (176 rows) charged the buyer-paid 3,000 to the seller and was
// restored from its backup.
// MARGIN-FIX-2 (2026-12-13): the price is salePrice − instant discount (benefit
// blob, else Product.instant_discount in won; product-margin.ts productDiscount),
// fee and margin on that — 191/201 rows carry a discount. Before AB the stored margin used a
// fixed 5.8% fee; AB applies the new rule only to rows edited since, so older
// rows still carry the old value.
//
// Scope: rows with supplierPrice > 0 and salePrice > 0 (the rule returns 0
// otherwise; rows with no supplier price are listed as a count only, never
// changed here). App DB only — nothing is sent to any store (#409).
//
// MODES:
//   (default)                 dry-run: counts, change distribution, top 10, NO writes
//   --go --confirm            write a backup JSON first, then update changed rows
//                             (each update is guarded by the old margin value, so
//                             a row edited meanwhile is skipped, not overwritten)
//   --restore <file> --confirm  put the margins from a backup JSON back (same guard)
//
// Run from the repo root (reads .env / .env.local there):
//   npx tsx scripts/recalc-stored-margin.ts
//   npx tsx scripts/recalc-stored-margin.ts --go --confirm
//   npx tsx scripts/recalc-stored-margin.ts --restore backups/recalc-stored-margin-<ts>.json.backup --confirm
// Backups go to ./backups/ (*.backup is gitignored).
// ============================================================================

import { loadEnvConfig } from '@next/env';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

loadEnvConfig(process.cwd(), true);

interface Row {
  id: string;
  name: string;
  status: string;
  published: boolean;
  salePrice: number;
  supplierPrice: number;
  shippingFee: number;
  shippingFeeType: string;
  supplierShippingFee: number;
  shipNet: number;
  discount: number;
  netSale: number;
  profit: number;
  before: number;
  after: number;
  delta: number;
}

interface BackupFile {
  script: 'recalc-stored-margin';
  createdAt: string;
  feeRate: number;
  orderMgmtFeeRate?: number;
  sellerGrade: string;
  rows: Array<{ id: string; name: string; before: number; after: number }>;
}

const BUCKETS: Array<{ label: string; test: (d: number) => boolean }> = [
  { label: '-2%p 이하', test: (d) => d <= -2 },
  { label: '-2~0%p', test: (d) => d > -2 && d < 0 },
  { label: '0 (변화 없음)', test: (d) => d === 0 },
  { label: '0~+2%p', test: (d) => d > 0 && d < 2 },
  { label: '+2%p 이상', test: (d) => d >= 2 },
];

const round1 = (n: number) => Math.round(n * 10) / 10;
const krw = (n: number) => `${n.toLocaleString('ko-KR')}원`;

async function main() {
  const args = process.argv.slice(2);
  const confirm = args.includes('--confirm');
  const apply = args.includes('--go') && confirm;
  const restoreIdx = args.indexOf('--restore');
  const restoreFile = restoreIdx >= 0 ? args[restoreIdx + 1] : null;

  const { prisma } = await import('../src/lib/prisma');

  if (restoreFile) {
    if (!confirm) throw new Error('--restore needs --confirm');
    const backup = JSON.parse(readFileSync(restoreFile, 'utf-8')) as BackupFile;
    if (backup.script !== 'recalc-stored-margin') throw new Error('not a recalc-stored-margin backup');
    let restored = 0;
    let skipped = 0;
    for (const r of backup.rows) {
      const res = await prisma.product.updateMany({ where: { id: r.id, margin: r.after }, data: { margin: r.before } });
      if (res.count > 0) restored += res.count; else skipped += 1;
    }
    console.log(`[recalc-stored-margin] RESTORE ${restoreFile}: restored ${restored}, skipped ${skipped} (edited since)`);
    await prisma.$disconnect();
    return;
  }

  const { storedMarginPct, sellerShippingCost, productMargin, productDiscount } = await import('../src/lib/products/product-margin');
  const { getSellerGrade } = await import('../src/lib/seller-grade.server');
  const { getMarginRatesByGrade } = await import('../src/lib/naver-fee-rates-2026');

  const grade = await getSellerGrade();
  const rates = getMarginRatesByGrade(grade);
  const feeRate = rates.feeRate;
  console.log(`[recalc-stored-margin] mode = ${apply ? 'APPLY' : 'dry-run'} · 등급 ${grade} · 수수료 ${(feeRate * 100).toFixed(3)}% (부가세 포함) · 배송비 주문관리 ${(rates.orderMgmtFeeRate * 100).toFixed(3)}%`);

  const all = await prisma.product.findMany({
    select: { id: true, name: true, status: true, naverProductId: true, salePrice: true, supplierPrice: true, shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true, instant_discount: true, customer_benefit: true, margin: true },
  });
  const noSupply = all.filter((p) => !(p.supplierPrice > 0) || !(p.salePrice > 0));
  const noSupplyNonZero = noSupply.filter((p) => (p.margin ?? 0) !== 0).length;

  const rows: Row[] = all
    .filter((p) => p.supplierPrice > 0 && p.salePrice > 0)
    .map((p) => {
      const before = Number(p.margin) || 0;
      const shipping = { shippingFeeType: p.shipping_fee_type ?? 'paid', shippingFee: p.shippingFee, supplierShippingFee: p.supplierShippingFee, freeThreshold: p.freeShippingThreshold };
      const discount = productDiscount(p);
      const after = storedMarginPct(p.supplierPrice, p.salePrice, shipping, rates, discount);
      const pm = productMargin(p.supplierPrice, p.salePrice, shipping, rates, discount);
      return {
        id: p.id,
        name: p.name,
        status: p.status,
        published: !!p.naverProductId,
        salePrice: p.salePrice,
        supplierPrice: p.supplierPrice,
        shippingFee: p.shippingFee,
        shippingFeeType: p.shipping_fee_type ?? 'paid',
        supplierShippingFee: p.supplierShippingFee,
        shipNet: pm.shipping.net,
        discount: pm.discount,
        netSale: pm.netSale,
        profit: Math.round(pm.profit),
        before,
        after,
        delta: round1(after - before),
      };
    });
  const changed = rows.filter((r) => r.before !== r.after);

  console.log(`\n전체 상품 ${all.length} · 계산 대상(공급가·판매가 있음) ${rows.length} · 바뀔 상품 ${changed.length} (발행 ${changed.filter((r) => r.published).length} / 미발행 ${changed.filter((r) => !r.published).length})`);
  console.log(`공급가 또는 판매가 없음 ${noSupply.length} (그중 저장 마진이 0이 아닌 것 ${noSupplyNonZero} — 이 스크립트는 건드리지 않음)`);

  const byType = new Map<string, number>();
  for (const r of rows) byType.set(r.shippingFeeType, (byType.get(r.shippingFeeType) ?? 0) + 1);
  console.log(`배송비 유형: ${Array.from(byType.entries()).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  const withDiscount = rows.filter((r) => r.discount > 0);
  console.log(`즉시할인 있음: ${withDiscount.length} / ${rows.length}${withDiscount.length ? ` (평균 ${krw(Math.round(withDiscount.reduce((a, r) => a + r.discount, 0) / withDiscount.length))})` : ''}`);
  if (rows.length > 0) {
    const avgBefore = rows.reduce((a, r) => a + r.before, 0) / rows.length;
    const avgAfter = rows.reduce((a, r) => a + r.after, 0) / rows.length;
    console.log(`평균 마진: 지금 저장값 ${round1(avgBefore)}% → 새 규칙 ${round1(avgAfter)}%`);
  }
  const lowAfter = rows.filter((r) => r.after < 15);
  console.log(`새 규칙 마진 15% 미만: ${lowAfter.length}${lowAfter.length ? ' — ' + lowAfter.slice(0, 7).map((r) => `${r.name.slice(0, 20)} ${r.after}%`).join(', ') : ''}`);
  console.log(`새 규칙 마진 30% 미만: ${rows.filter((r) => r.after < 30).length} · 건당 이익 1,500원 미만: ${rows.filter((r) => r.profit < 1500).length} · 적자(이익 < 0): ${rows.filter((r) => r.profit < 0).length}`);

  console.log('\n마진 변화 분포 (이후 − 이전, 계산 대상 전체)');
  for (const b of BUCKETS) {
    const n = rows.filter((r) => b.test(r.delta)).length;
    console.log(`  ${b.label.padEnd(12)} ${String(n).padStart(4)}`);
  }
  if (rows.length > 0) {
    const avg = rows.reduce((s, r) => s + r.delta, 0) / rows.length;
    console.log(`  평균 변화 ${round1(avg)}%p`);
  }

  console.log('\n변화 큰 상위 10개');
  const top = [...changed].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name)).slice(0, 10);
  for (const r of top) {
    console.log(`  ${r.delta > 0 ? '+' : ''}${r.delta}%p  ${round1(r.before)}% → ${r.after}%  판매가 ${krw(r.salePrice)}${r.discount > 0 ? `−할인 ${krw(r.discount)}=${krw(r.netSale)}` : ''} · 이익 ${krw(r.profit)} · 공급가 ${krw(r.supplierPrice)} · 배송 ${r.shippingFeeType} ${krw(r.shippingFee)}/공급 ${krw(r.supplierShippingFee)} 순 ${krw(r.shipNet)}  ${r.published ? '[발행]' : '[미발행]'} ${r.name.slice(0, 40)}`);
  }

  if (!apply) {
    console.log('\ndry-run: 아무것도 바꾸지 않았습니다. 적용은 --go --confirm (대표님 GO 후).');
    await prisma.$disconnect();
    return;
  }

  // Backup first: nothing is written until the file is on disk.
  const dir = join(process.cwd(), 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(dir, `recalc-stored-margin-${stamp}.json.backup`);
  const backup: BackupFile = {
    script: 'recalc-stored-margin',
    createdAt: new Date().toISOString(),
    feeRate,
    orderMgmtFeeRate: rates.orderMgmtFeeRate,
    sellerGrade: grade,
    rows: changed.map((r) => ({ id: r.id, name: r.name, before: r.before, after: r.after })),
  };
  writeFileSync(file, JSON.stringify(backup, null, 2), 'utf-8');
  console.log(`\n백업 저장: ${file} (${backup.rows.length}행)`);

  let updated = 0;
  let skipped = 0;
  for (const r of changed) {
    // Guard on the value we read: a row edited since the read keeps its edit.
    const res = await prisma.product.updateMany({ where: { id: r.id, margin: r.before }, data: { margin: r.after } });
    if (res.count > 0) updated += res.count; else skipped += 1;
  }
  console.log(`APPLY 완료: 갱신 ${updated} · 건너뜀 ${skipped} (읽은 뒤 수정된 상품)`);
  console.log(`되돌리기: npx tsx scripts/recalc-stored-margin.ts --restore ${file} --confirm`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('[recalc-stored-margin] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
