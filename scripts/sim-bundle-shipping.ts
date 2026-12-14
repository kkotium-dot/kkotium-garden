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
// Usage:
//   npx tsx scripts/sim-bundle-shipping.ts              # last 90 days
//   npx tsx scripts/sim-bundle-shipping.ts --days 30
//   npx tsx scripts/sim-bundle-shipping.ts --threshold 30000 --all-status --detail
// ============================================================================
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

const EXCLUDED = new Set(['CANCELLED', 'CANCEL_REQUESTED', 'RETURNED', 'RETURN_REQUESTED']);

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback;
}
const krw = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;

interface Item {
  orderId: string;
  name: string;
  qty: number;
  listPrice: number;
  supplierId: string;
  supplierName: string;
  supplierFee: number;
  actualFee: number;
}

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
  const byNo = new Map(products.map((p) => [p.naverProductId!, p]));

  console.log(`[sim-bundle-shipping] READ ONLY · 최근 ${days}일 · 조건부 무료 ${krw(threshold)} (정가 합계) · MAX 그룹 1개`);
  console.log(`상품주문 행 ${orders.length}개${allStatus ? ' (취소·반품 포함)' : ''}`);

  const checkouts = new Map<string, Item[]>();
  let excluded = 0;
  const unmatched: string[] = [];
  for (const o of orders) {
    if (!allStatus && EXCLUDED.has(o.status)) { excluded++; continue; }
    const p = o.productId ? byNo.get(o.productId) : undefined;
    if (!p) { unmatched.push(`${o.id} ${o.productName ?? ''} (${o.productId ?? '상품번호 없음'})`); continue; }
    const when = (o.paymentDate ?? o.createdAt).toISOString();
    const key = [when, o.customerName, o.customerPhone, o.shippingAddress].join('|');
    const qty = o.quantity ?? 1;
    const list = checkouts.get(key) ?? [];
    list.push({
      orderId: o.id, name: p.name, qty, listPrice: p.salePrice * qty,
      supplierId: p.supplierId, supplierName: p.supplier?.name ?? p.supplierId,
      supplierFee: p.supplierShippingFee, actualFee: o.shippingFee ?? 0,
    });
    checkouts.set(key, list);
  }

  let n = 0, multiSupplier = 0, freeCount = 0;
  let sumReceived = 0, sumPaid = 0, sumActual = 0;
  const rows: string[] = [];
  for (const [key, items] of Array.from(checkouts.entries())) {
    n++;
    const listSum = items.reduce((s, i) => s + i.listPrice, 0);
    const received = listSum >= threshold ? 0 : Math.max(...items.map((i) => i.supplierFee));
    const perSupplier = new Map<string, number>();
    for (const i of items) perSupplier.set(i.supplierId, Math.max(perSupplier.get(i.supplierId) ?? 0, i.supplierFee));
    const paid = Array.from(perSupplier.values()).reduce((s, v) => s + v, 0);
    const actual = items.reduce((s, i) => s + i.actualFee, 0);
    if (perSupplier.size > 1) multiSupplier++;
    if (received === 0) freeCount++;
    sumReceived += received; sumPaid += paid; sumActual += actual;
    if (detail) {
      rows.push([
        key.split('|')[0].slice(0, 16), items.length, perSupplier.size, krw(listSum),
        krw(received), krw(paid), krw(paid - received), krw(actual),
        items.map((i) => `${i.supplierName}:${i.name.slice(0, 14)}x${i.qty}`).join(' / '),
      ].join('\t'));
    }
  }

  if (detail && rows.length) {
    console.log('\n결제시각\t상품주문\t공급사\t정가합계\t받음(안)\t냄\t추가부담\t실제받음\t상품');
    rows.forEach((r) => console.log(r));
  }
  console.log(`\n제외(취소·반품) ${excluded}행 · 앱 DB 상품 매칭 실패 ${unmatched.length}행`);
  unmatched.slice(0, 10).forEach((u) => console.log(`  - ${u}`));
  if (unmatched.length > 10) console.log(`  ... 외 ${unmatched.length - 10}행`);
  console.log(`\n주문(결제 묶음) 수: ${n} · 공급사 2곳 이상 ${multiSupplier} · 무료 판정 ${freeCount}`);
  console.log(`받았을 배송비 합계: ${krw(sumReceived)}`);
  console.log(`공급사에 냈을 배송비 합계: ${krw(sumPaid)}`);
  console.log(`추가 부담 합계(냄 - 받음): ${krw(sumPaid - sumReceived)}`);
  console.log(`건당 평균 추가 부담: ${n ? krw((sumPaid - sumReceived) / n) : '-'}`);
  console.log(`참고 · 실제 받은 배송비 합계(Order.shippingFee): ${krw(sumActual)} → 실제 기준 부담 ${krw(sumPaid - sumActual)}`);
  console.log('\n읽기 전용: 아무것도 바꾸지 않았습니다.');
}

main().catch((e) => {
  console.error('[sim-bundle-shipping] 실패:', e instanceof Error ? e.message : e);
  process.exit(1);
});
