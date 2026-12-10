// src/app/api/products/[id]/apply-substitute-source/route.ts
// ============================================================================
// SUBSTITUTE_APPLY_2026-12-09 (D-SOURCE-1) — swap a listing's supply source to
// the chosen Domeggook item. App DB only; the store listing is untouched here.
//   POST { productNo, dryRun? (default true) }
// Steps (real run): confirm the item is on sale -> resolve/create its supplier
// -> update supplier_product_code / platform / supplierPrice / supplier ->
// set sellerProductCode to "DMM_<new no>" so the next store sync updates the
// Naver seller code -> log a SUPPLIER_REPLACED event -> take a fresh inventory
// snapshot (the supplier-gone streak ends on the next read).
// The response's `nextSteps` tells the operator what is left to do by hand.
// J (2026-12-10, #411): the new item becomes the 1st entry of the seller-code
// priority chain; the old entries stay behind it, so the previous source is
// kept (and can be restored by moving it back to the front).
// ============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdapter } from '@/lib/sources';
import { resolveSupplierForSeller } from '@/lib/suppliers/auto-assign';
import { pollSingleProduct } from '@/lib/dome-inventory-poller';
import { chainKey, chainOf } from '@/lib/products/supplier-chain';

export const dynamic = 'force-dynamic';

const STATUS_ACTIVE = '판매중'; // on sale
const PLATFORM = 'DMM';

// Operator-facing next steps (shown as a checklist in the substitute flow).
const NEXT_STEP_VERIFY = '도매꾹 상세에서 같은 상품(옵션·스펙)인지 확인'; // confirm it is the same item
const NEXT_STEP_MARGIN = '공급가가 바뀌었으면 판매가·마진 확인'; // check price and margin
const NEXT_STEP_SYNC = "씨앗심기에서 '네이버 수정 반영' → 미리보기 → GO (판매자코드·가격 스토어 반영)"; // sync to store

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const body = await request.json().catch(() => ({}));
    const productNo = typeof body?.productNo === 'string' ? body.productNo.trim() : '';
    const dryRun = body?.dryRun !== false;
    if (!/^\d+$/.test(productNo)) return NextResponse.json({ success: false, error: 'numeric productNo required' }, { status: 400 });

    const p = await prisma.product.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, salePrice: true, supplierPrice: true, supplier_product_code: true, supplier_platform_code: true, supplier_code_chain: true, supplierId: true, sellerProductCode: true, naverProductId: true },
    });
    if (!p) return NextResponse.json({ success: false, error: 'product not found' }, { status: 404 });

    const adapter = getAdapter(PLATFORM);
    if (!adapter) return NextResponse.json({ success: false, error: 'DMM adapter not registered' }, { status: 500 });
    const [snap] = await adapter.getInventory([productNo]);
    if (!snap || snap.status !== STATUS_ACTIVE || snap.qty <= 0) {
      return NextResponse.json({ success: false, error: 'chosen item is not on sale or has no stock', snapshot: snap ?? null }, { status: 409 });
    }
    const newSellerCode = `${PLATFORM}_${productNo}`;
    const clash = await prisma.product.findFirst({ where: { sellerProductCode: newSellerCode, NOT: { id: p.id } }, select: { id: true, sku: true } });
    if (clash) return NextResponse.json({ success: false, error: 'another product already uses this supplier item', clash }, { status: 409 });

    const supplyPrice = snap.supplierPrice ?? null;
    const newKey = chainKey({ platform: PLATFORM, code: productNo });
    const newChain = [newKey, ...chainOf(p).map(chainKey).filter((k) => k !== newKey)];
    const plan = {
      product: { id: p.id, name: p.name, salePrice: p.salePrice },
      from: { supplierProductCode: p.supplier_product_code, supplierPrice: p.supplierPrice },
      to: { supplierProductCode: productNo, supplierPrice: supplyPrice, seller: snap.sellerName ?? snap.sellerId, qty: snap.qty, sellerProductCode: newSellerCode },
      chain: { from: chainOf(p).map(chainKey), to: newChain },
      grossMarginPct: supplyPrice && p.salePrice > 0 ? Math.round(((p.salePrice - supplyPrice) / p.salePrice) * 1000) / 10 : null,
      nextSteps: [NEXT_STEP_VERIFY, NEXT_STEP_MARGIN, ...(p.naverProductId ? [NEXT_STEP_SYNC] : [])],
    };
    if (dryRun) return NextResponse.json({ success: true, dryRun: true, plan });

    const supplier = snap.sellerId ? await resolveSupplierForSeller(snap.sellerId, snap.sellerName ?? null) : null;
    await prisma.product.update({
      where: { id: p.id },
      data: {
        supplier_product_code: productNo,
        supplier_platform_code: PLATFORM,
        supplier_code_chain: newChain,
        sellerProductCode: newSellerCode,
        ...(supplyPrice ? { supplierPrice: supplyPrice } : {}),
        ...(supplier ? { supplierId: supplier.id } : {}),
      },
    });
    try {
      await prisma.productEvent.create({
        data: {
          productId: p.id,
          type: 'SUPPLIER_REPLACED',
          oldValue: p.supplier_product_code ?? '',
          newValue: productNo,
          note: `substitute source (seller ${snap.sellerId ?? '?'}, supply ${supplyPrice ?? '?'})`,
        },
      });
    } catch {
      // Event log is best-effort.
    }
    let fresh: { qty: number; status: string } | null = null;
    try { fresh = await pollSingleProduct(productNo); } catch { fresh = null; }
    return NextResponse.json({ success: true, dryRun: false, plan, supplierCreated: supplier?.created ?? false, freshSnapshot: fresh });
  } catch (e: unknown) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
