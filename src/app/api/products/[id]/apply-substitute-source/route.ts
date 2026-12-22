// src/app/api/products/[id]/apply-substitute-source/route.ts
// ============================================================================
// SUBSTITUTE_APPLY_2026-12-09 (D-SOURCE-1) — swap a listing's supply source to
// the chosen Domeggook item. App DB only; the store listing is untouched here.
//   POST { productNo, platform? ('DMM' default | 'OWC'), dryRun? (default true) }
// L (2026-12-11): any supported platform; the app's sellerProductCode is set
// to the standard chain code (formatSellerCode, e.g. "DMM_123-OWC_WAB1234")
// so the next store sync carries it — nothing is written to the store here.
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
import { chainKey, chainOf, formatSellerCode } from '@/lib/products/supplier-chain';
import { SUPPORTED_SUPPLIER_PLATFORMS, parsePerOptionSellerCode } from '@/lib/products/seller-code-parse';

export const dynamic = 'force-dynamic';

const STATUS_ACTIVE = '판매중'; // on sale
const DEFAULT_PLATFORM = 'DMM';
const PLATFORM_NAME: Record<string, string> = { DMM: '도매꾹', OWC: '오너클랜' };
const CODE_PATTERN: Record<string, RegExp> = { DMM: /^\d{5,}$/, OWC: /^W[A-Z0-9]{6}$/ };

// Operator-facing next steps (shown as a checklist in the substitute flow).
const NEXT_STEP_VERIFY = (platform: string) => `${PLATFORM_NAME[platform] ?? platform} 상세에서 같은 상품(옵션·스펙)인지 확인`; // confirm it is the same item
const NEXT_STEP_MARGIN = '공급가가 바뀌었으면 판매가·마진 확인'; // check price and margin
const NEXT_STEP_SYNC = "씨앗심기에서 '네이버 수정 반영' → 미리보기 → GO (판매자코드·가격 스토어 반영)"; // sync to store
const NEXT_STEP_SELLER_CODE = (code: string) => `스토어 판매자코드가 '${code}'(으)로 바뀌어요 — 스토어 반영 전에 확인`; // seller code note
// D-CODE-1: per-option listings keep the main code; the new code goes into the option row.
const NEXT_STEP_OPTION_CODE = (code: string) => `옵션별 공급처 상품이에요 — 메인 판매자코드는 그대로 두고, 교체한 옵션의 '판매자관리코드' 칸에 '${code}'을(를) 넣으세요 (스마트스토어센터 옵션 목록)`;

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const body = await request.json().catch(() => ({}));
    const PLATFORM = typeof body?.platform === 'string' ? body.platform.toUpperCase() : DEFAULT_PLATFORM;
    if (!SUPPORTED_SUPPLIER_PLATFORMS.has(PLATFORM)) return NextResponse.json({ success: false, error: `unsupported platform ${PLATFORM}` }, { status: 400 });
    const rawNo = typeof body?.productNo === 'string' ? body.productNo.trim() : '';
    const productNo = PLATFORM === 'OWC' ? rawNo.toUpperCase() : rawNo;
    const dryRun = body?.dryRun !== false;
    if (!CODE_PATTERN[PLATFORM].test(productNo)) return NextResponse.json({ success: false, error: `invalid ${PLATFORM} productNo` }, { status: 400 });

    const p = await prisma.product.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, salePrice: true, supplierPrice: true, supplier_product_code: true, supplier_platform_code: true, supplier_code_chain: true, supplierId: true, sellerProductCode: true, naverProductId: true },
    });
    if (!p) return NextResponse.json({ success: false, error: 'product not found' }, { status: 404 });

    const adapter = getAdapter(PLATFORM);
    if (!adapter) return NextResponse.json({ success: false, error: `${PLATFORM} adapter not registered` }, { status: 500 });
    const [snap] = await adapter.getInventory([productNo]);
    // A read that failed (rate limit, timeout) is not "not on sale" — say so (#260).
    if (snap && (snap.status === 'unknown' || snap.status === 'error' || !snap.status)) {
      return NextResponse.json({ success: false, error: 'supplier lookup failed — try again shortly', lookupFailed: true, snapshot: snap }, { status: 503 });
    }
    if (!snap || snap.status !== STATUS_ACTIVE || snap.qty <= 0) {
      return NextResponse.json({ success: false, error: 'chosen item is not on sale or has no stock', snapshot: snap ?? null }, { status: 409 });
    }
    // Another listing already tracking this supplier item (legacy rows: NULL platform = DMM).
    const clash = await prisma.product.findFirst({
      where: {
        supplier_product_code: productNo,
        NOT: { id: p.id },
        ...(PLATFORM === 'DMM' ? { OR: [{ supplier_platform_code: 'DMM' }, { supplier_platform_code: null }] } : { supplier_platform_code: PLATFORM }),
      },
      select: { id: true, sku: true },
    });
    if (clash) return NextResponse.json({ success: false, error: 'another product already uses this supplier item', clash }, { status: 409 });

    const supplyPrice = snap.supplierPrice ?? null;
    const newKey = chainKey({ platform: PLATFORM, code: productNo });
    const newEntries = [{ platform: PLATFORM, code: productNo }, ...chainOf(p).filter((e) => chainKey(e) !== newKey)];
    const newChain = newEntries.map(chainKey);
    // D-CODE-1 (2026-12-11): per-option seller code -> keep it, suggest the option-row code.
    const perOption = parsePerOptionSellerCode(p.sellerProductCode);
    const optionCode = perOption.length > 0 ? formatSellerCode([{ platform: PLATFORM, code: productNo }]) : null;
    const newSellerCode = optionCode ? (p.sellerProductCode as string) : formatSellerCode(newEntries);
    const plan = {
      product: { id: p.id, name: p.name, salePrice: p.salePrice },
      from: { platform: p.supplier_platform_code ?? (p.supplier_product_code ? DEFAULT_PLATFORM : null), supplierProductCode: p.supplier_product_code, supplierPrice: p.supplierPrice, sellerProductCode: p.sellerProductCode },
      to: { platform: PLATFORM, supplierProductCode: productNo, supplierPrice: supplyPrice, seller: snap.sellerName ?? snap.sellerId, qty: snap.qty, sellerProductCode: newSellerCode },
      chain: { from: chainOf(p).map(chainKey), to: newChain },
      grossMarginPct: supplyPrice && p.salePrice > 0 ? Math.round(((p.salePrice - supplyPrice) / p.salePrice) * 1000) / 10 : null,
      // D-CODE-1: per-option listing -> option-row code suggestion instead of a new main code.
      optionCode: optionCode ? { code: optionCode, options: perOption } : null,
      nextSteps: [
        NEXT_STEP_VERIFY(PLATFORM),
        NEXT_STEP_MARGIN,
        optionCode ? NEXT_STEP_OPTION_CODE(optionCode) : NEXT_STEP_SELLER_CODE(newSellerCode),
        ...(p.naverProductId ? [NEXT_STEP_SYNC] : []),
      ],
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
    try { fresh = await pollSingleProduct(productNo); } catch (e) {
      console.warn(`[apply-substitute-source] stock read failed for ${productNo}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`);
      fresh = null;
    }
    return NextResponse.json({ success: true, dryRun: false, plan, supplierCreated: supplier?.created ?? false, freshSnapshot: fresh });
  } catch (e: unknown) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
