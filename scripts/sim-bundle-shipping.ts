// scripts/sim-bundle-shipping.ts
// ============================================================================
// BUNDLE-SIM (2026-12-14) — READ ONLY. Replays recent orders under the
// proposed store policy (SHIPPING_BUNDLE_POLICY_2026-12-13.md): every product
// in ONE bundle group charged the LARGEST fee (MAX), conditional free at a
// 30,000 LIST price sum (before the instant discount, cart test 2026-12-13).
//
// Per checkout:
//   received (scenario) = listSum >= threshold ? 0 : max(base fee of the items)
//                         base fee = Product.supplierShippingFee (policy: base
//                         fee = supplier fee)
//   paid                = sum over distinct suppliers of max(supplierShippingFee)
//                         (dropship: one parcel per supplier, no supplier-side
//                         free threshold applied)
//   extra burden        = paid - received
// Also prints the actual received fee (Order.shippingFee sum) for comparison.
//
// Assumptions (stated, not verified):
//   - Order rows are Naver PRODUCT orders; the parent order id is not stored,
//     so one checkout = same paymentDate + customerName + customerPhone +
//     shippingAddress.
//   - List price = Product.salePrice x quantity (option price not stored on
//     Order). Rows whose product is not in the app DB are listed and skipped.
//   - Cancelled / return-requested / returned checkouts are excluded by default.
//
// Nothing is written: SELECT only, no Naver call.
//
// BUNDLE-SIM rule lives in src/lib/shipping/bundle-burden.ts (shared with the
// monthly budget line, SHIP-MARGIN-3).
//
// Usage:
//   npx tsx scripts/sim-bundle-shipping.ts              # last 90 days
//   npx tsx scripts/sim-bundle-shipping.ts --days 30
//   npx tsx scripts/sim-bundle-shipping.ts --threshold 30000 --all-status --detail
// ============================================================================
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback;
}
const krw = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

async function main() {
  const days = arg('--days', 90);
  const threshold = arg('--threshold', 30000);
  const allStatus = process.argv.includes('--all-status');
  const detail = process.argv.includes('--detail');
  const since = new Date(Date.now() - days * 86400000);

  const { prisma } = await import('../src/lib/prisma');
  const orders = await prisma.order.findMany({
    where: { OR: [{ paymentDate: { gte: since } }, { paymentDate: null, createdAt: { gte: since } }] },
    select: {
      id: true, status: true, productId: true, productName: true, quantity: true,
      paymentDate: true, createdAt: true, customerName: true, customerPhone: true,
      shippingAddress: true, shippingFee: true,
    },
    orderBy: { paymentDate: 'asc' },
  });
  const originNos = Array.from(new Set(orders.map((o) => o.productId).filter((v): v is string => !!v)));
  const products = await prisma.product.findMany({
    where: { naverProductId: { in: originNos } },
    select: {
      naverProductId: true, name: true, salePrice: true, supplierShippingFee: true,
      supplierId: true, supplier: { select: { name: true } },
    },
  });
  await prisma.$disconnect();

  console.log(`[sim-bundle-shipping] READ ONLY · 최근 ${days}일 · 조건부 무료 ${krw(threshold)} (정가 합계) · MAX 그룹 1개`);
  console.log(`상품주문 행 ${orders.length}개${allStatus ? ' (취소·반품 포함)' : ''}`);

  const { computeBundleBurden } = await import('../src/lib/shipping/bundle-burden');
  const r = computeBundleBurden(
    orders,
    products.map((p) => ({ ...p, supplierName: p.supplier?.name ?? null })),
    threshold,
    { includeCancelled: allStatus },
  );

  if (detail && r.checkouts.length) {
    console.log('\n결제시각\t상품주문\t공급사\t정가합계\t받음(안)\t냄\t추가부담\t실제받음\t상품');
    for (const c of r.checkouts) {
      console.log([
        c.at.toISOString().slice(0, 16), c.items.length, c.suppliers, krw(c.listSum),
        krw(c.received), krw(c.paid), krw(c.extra), krw(c.actual),
        c.items.map((i) => `${i.supplierName}:${i.name.slice(0, 14)}x${i.qty}`).join(' / '),
      ].join('\t'));
    }
  }
  console.log(`\n제외(취소·반품) ${r.excludedRows}행 · 앱 DB 상품 매칭 실패 ${r.unmatched.length}행`);
  r.unmatched.slice(0, 10).forEach((u) => console.log(`  - ${u}`));
  if (r.unmatched.length > 10) console.log(`  ... 외 ${r.unmatched.length - 10}행`);
  console.log(`\n주문(결제 묶음) 수: ${r.count} · 공급사 2곳 이상 ${r.multiSupplier} · 무료 판정 ${r.freeCount}`);
  console.log(`받았을 배송비 합계: ${krw(r.received)}`);
  console.log(`공급사에 냈을 배송비 합계: ${krw(r.paid)}`);
  console.log(`추가 부담 합계(냄 - 받음): ${krw(r.extra)}`);
  console.log(`건당 평균 추가 부담: ${r.count ? krw(r.extra / r.count) : '-'}`);
  console.log(`참고 · 실제 받은 배송비 합계(Order.shippingFee): ${krw(r.actual)} → 실제 기준 부담 ${krw(r.paid - r.actual)}`);
  console.log('\n읽기 전용: 아무것도 바꾸지 않았습니다.');
}

main().catch((e) => {
  console.error('[sim-bundle-shipping] 실패:', e instanceof Error ? e.message : e);
  process.exit(1);
});
