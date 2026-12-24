// app/api/products/[id]/route.ts
// A-7: Enhanced margin danger Discord alert — shows target 42% vs actual
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendDiscord, buildPriceChangeEmbed } from '@/lib/discord';
import { captureDeletionSnapshots, recordProductDeletedEvents } from '@/lib/products/deletion-audit';
import { resolveCategoryDbId, isValidCategoryDbId } from '@/lib/naver/category-sync';
import { resolveEffectiveStock } from '@/lib/products/effective-stock';
import { storedMarginPct, productMargin, hasCost, productDiscount } from '@/lib/products/product-margin';
import { getStoredMarginRates } from '@/lib/seller-grade.server';


export const dynamic = 'force-dynamic';
const TARGET_MARGIN_RATE = 0.42; // 42% target margin threshold
// MARGIN-FIX (2026-12-12): the alert's net margin uses the single rule
// (product-margin.ts) — it had its own fixed 5.733% fee and always charged the
// shipping fee to the seller.

/**
 * PATCH: Partial update — status, shipping_template_id, supplierId, price, etc.
 * A-7: Triggers enhanced Discord margin alert when net margin drops below target
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const body = await request.json();

    const allowed = [
      'status', 'shipping_template_id', 'supplierId',
      'salePrice', 'supplierPrice', 'aiScore',
      'naverProductId', 'naverCategoryCode',
      'name', 'keywords', 'tags', 'aiGeneratedTitle', 'updatedAt',
      'naver_title', 'naver_keywords', 'naver_description',
      // 2026-09-02 (반자동 개입큐 저장단계 연결): 씨앗심기에서 사람이 매처 후보
      // 칩을 클릭해 category_id를 확정해도, 이 route가 그 필드를 몰라 저장이
      // 끊겨 있었다(Desktop 실측). naver_categories FK 유효성은 아래에서 검증.
      'category_id',
    ] as const;

    const data: Record<string, unknown> = {};
    for (const key of allowed) {
      if (key in body) {
        data[key] = body[key];
      }
    }

    // 무효 category_id 방어 — naver_categories에 없는 id면 그대로 버리지 않고
    // 이 필드만 저장에서 제외한다(다른 필드는 계속 저장되게, #150과 동일 원칙).
    if ('category_id' in data) {
      const raw = data.category_id;
      if (raw === null) {
        // explicit clear (clear-known-wrong-category-labels.ts와 동일 의미) — 허용.
      } else if (typeof raw !== 'string' || !(await isValidCategoryDbId(raw))) {
        console.warn('[PATCH /api/products/[id]] invalid category_id dropped:', JSON.stringify(raw).slice(0, 80));
        delete data.category_id;
      }
    }
    // naverCategoryCode가 이번 요청으로 실제로 "바뀌었을" 때만 category_id를
    // 함께 채운다(사람이 막 선택한 값이므로 안전 — 구백필처럼 과거 미검증
    // 코드를 되짚는 게 아니다). 값이 안 바뀌었는데도 derive하면, 씨앗심기를
    // 그냥 열기만 해도 autosave가 매번 같은 naverCategoryCode를 재전송해
    // stale(과거 오분류) 코드로 category_id를 되살리는 사고가 난다(2026-09-03
    // 프로덕션 실측: 64구 아이스틀이 clear-known-wrong 이후 편집화면을 열기만
    // 했는데 홍합 category_id가 재기입됨).
    if ('naverCategoryCode' in data && !('category_id' in data) && typeof data.naverCategoryCode === 'string') {
      const prevProduct = await prisma.product.findUnique({ where: { id }, select: { naverCategoryCode: true } });
      if (data.naverCategoryCode !== (prevProduct?.naverCategoryCode ?? '')) {
        const resolved = await resolveCategoryDbId(data.naverCategoryCode);
        if (resolved) data.category_id = resolved;
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ success: false, error: 'No valid fields to update' }, { status: 400 });
    }

    // Capture existing values before update
    const priceChanged =
      ('supplierPrice' in data && typeof data.supplierPrice === 'number') ||
      ('salePrice'     in data && typeof data.salePrice     === 'number');

    let existing: {
      name: string; sku: string;
      supplierPrice: number; salePrice: number; shippingFee: number | null;
      shipping_fee_type: string | null; supplierShippingFee: number; freeShippingThreshold: number | null;
      instant_discount: unknown; customer_benefit: unknown;
    } | null = null;
    let rates: Awaited<ReturnType<typeof getStoredMarginRates>> | null = null;

    if (priceChanged) {
      existing = await prisma.product.findUnique({
        where: { id },
        select: { name: true, sku: true, supplierPrice: true, salePrice: true, shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true, instant_discount: true, customer_benefit: true },
      });
      // MARGIN-FIX: a price change through PATCH also refreshes the stored
      // margin (it used to keep the old value until the next PUT).
      if (existing) {
        rates = await getStoredMarginRates();
        const sp = typeof data.supplierPrice === 'number' ? data.supplierPrice : existing.supplierPrice;
        const sale = typeof data.salePrice === 'number' ? data.salePrice : existing.salePrice;
        data.margin = storedMarginPct(sp, sale, {
          shippingFeeType: existing.shipping_fee_type ?? 'paid',
          shippingFee: existing.shippingFee,
          supplierShippingFee: existing.supplierShippingFee,
          freeThreshold: existing.freeShippingThreshold,
        }, rates, productDiscount(existing)); // MARGIN-FIX-2: after the instant discount
      }
    }

    const product = await prisma.product.update({ where: { id }, data });

    // A-7: Margin-aware Discord notification
    if (priceChanged && existing) {
      const oldSupplierPrice = existing.supplierPrice;
      const newSupplierPrice = typeof data.supplierPrice === 'number' ? data.supplierPrice : oldSupplierPrice;
      const oldSalePrice     = existing.salePrice;
      const newSalePrice     = typeof data.salePrice     === 'number' ? data.salePrice     : oldSalePrice;
      const shipping = {
        shippingFeeType: existing.shipping_fee_type ?? 'paid',
        shippingFee: existing.shippingFee,
        supplierShippingFee: existing.supplierShippingFee,
        freeThreshold: existing.freeShippingThreshold,
      };

      const changePct = oldSupplierPrice > 0
        ? ((newSupplierPrice - oldSupplierPrice) / oldSupplierPrice) * 100
        : 0;

      // Cost unknown on either side: there is no margin to compare.
      if (hasCost(oldSupplierPrice) && hasCost(newSupplierPrice) && (Math.abs(changePct) >= 1 || typeof data.salePrice === 'number')) {
        const disc = productDiscount(existing);
        const oldMargin = productMargin(oldSupplierPrice, oldSalePrice, shipping, rates ?? undefined, disc).margin;
        const newMargin = productMargin(newSupplierPrice, newSalePrice, shipping, rates ?? undefined, disc).margin;

        // Build embed with margin danger context (A-7)
        const embed = buildPriceChangeEmbed({
          changes: [{
            productId:   id,
            productName: existing.name,
            sku:         existing.sku,
            oldPrice:    oldSupplierPrice,
            newPrice:    newSupplierPrice,
            changePct,
            oldMargin,
            newMargin,
          }],
        });

        // A-7: Append margin danger warning when net margin falls below 42% target
        const targetPct = TARGET_MARGIN_RATE * 100;
        if (newMargin < targetPct) {
          // Cast to typed array — buildPriceChangeEmbed returns Record<string,unknown>
          const embedFields = embed.fields as Array<{ name: string; value: string; inline: boolean }> | undefined;
          if (embedFields) {
            embedFields.push({
              name: '마진 경고',
              value: `현재 순마진 **${newMargin.toFixed(1)}%** (목표 ${targetPct}% 미달 ${(targetPct - newMargin).toFixed(1)}%p 부족)\n판매가 조정 또는 공급가 재협상이 필요합니다.`,
              inline: false,
            });
          }
          // Override embed color to danger red
          embed.color = 0xDC2626;
        }

        sendDiscord('PRICE_CHANGE', '', [embed]).catch(() => {});

        prisma.productEvent.create({
          data: {
            productId: id,
            type:      'PRICE_CHANGE',
            oldValue:  String(oldSupplierPrice),
            newValue:  String(newSupplierPrice),
            note:      `${changePct >= 0 ? '+' : ''}${changePct.toFixed(1)}% / margin: ${oldMargin.toFixed(1)}% -> ${newMargin.toFixed(1)}%${newMargin < targetPct ? ' [DANGER]' : ''}`,
          },
        }).catch(() => {});
      }
    }

    if ('status' in data && typeof data.status === 'string') {
      prisma.productEvent.create({
        data: {
          productId: id,
          type:      'STATUS_CHANGE',
          newValue:  data.status as string,
          note:      'Status updated via PATCH',
        },
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, product });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    console.error('Product PATCH error:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * GET: Product detail
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        supplier: true,
        user: { select: { id: true, name: true, email: true } },
        diagnosis: true,
        // EFFECTIVE_STOCK_2026-09-21 (#51) — same two data sources
        // resolveEffectiveStock needs, so the 씨앗심기 edit-mode load can show
        // the operator the real current stock instead of always defaulting to
        // 100 (Product has no stock column to hydrate from).
        product_options: true,
        inventorySnapshots: { orderBy: { polledAt: 'desc' }, take: 1, select: { qty: true } },
        // SEED_ROUNDTRIP_2026-12-09 — the edit loader needs the linked template's
        // values to re-apply it (only the id was restored before).
        shipping_templates: true,
      },
    });
    if (!product) {
      return NextResponse.json({ success: false, error: '상품을 찾을 수 없습니다' }, { status: 404 });
    }
    const optionRows = Array.isArray((product as any).product_options?.option_rows)
      ? (product as any).product_options.option_rows
      : [];
    const effectiveStock = resolveEffectiveStock({
      hasOptions: optionRows.length > 0,
      optionRows,
      latestSnapshotQty: (product as any).inventorySnapshots?.[0]?.qty ?? null,
    });
    return NextResponse.json({ success: true, product: { ...product, effectiveStock: effectiveStock.stock, effectiveStockSource: effectiveStock.source } });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * DELETE: Product delete
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return NextResponse.json({ success: false, error: '상품을 찾을 수 없습니다' }, { status: 404 });
    }
    // 삭제 전에 스냅샷·처분판정 캡처(#315) — 삭제 후엔 재고 스냅샷이 cascade로
    // 사라져 판정 불가.
    const [snapshot] = await captureDeletionSnapshots([id]);
    await prisma.product.delete({ where: { id } });
    await recordProductDeletedEvents(snapshot ? [snapshot] : []);
    return NextResponse.json({ success: true, message: '상품이 삭제되었습니다' });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}

/**
 * PUT: Full product update — all 27 Naver SEO fields
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { id } = params;
    const body = await request.json();

    const {
      name, category, supplierPrice, salePrice, shippingFee,
      keywords, description, images, mainImage, options, hasOptions, status,
      naver_title, naver_keywords, naver_description, naver_brand,
      naver_manufacturer, naver_origin, naver_material, naver_color,
      naver_size, naver_weight, naver_care_instructions, naver_warranty,
      naver_certification, naver_tax_type, naver_gift_wrapping, naver_as_info,
      naver_delivery_info, naver_exchange_info, naver_refund_info,
      naver_min_order, naver_max_order, naver_adult_only, naver_parallel_import,
      naver_custom_option_1, naver_custom_option_2, naver_custom_option_3, naver_meta_tags,
    } = body;

    // Margin is computed ONLY when both prices arrive in the body — otherwise
    // we must NOT touch it (a naver_*-only PUT must not zero margin).
    let computedMargin: number | undefined;
    if (supplierPrice && salePrice) {
      // S (2026-12-12): single stored-margin rule (product-margin.ts).
      // MARGIN-FIX: shipping type / supplier shipping come from the row; the
      // shipping fee from the body when sent, else the row (was 0 when absent).
      const cur = await prisma.product.findUnique({ where: { id }, select: { shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true, instant_discount: true, customer_benefit: true } });
      computedMargin = storedMarginPct(parseInt(supplierPrice), parseInt(salePrice), {
        shippingFeeType: cur?.shipping_fee_type ?? 'paid',
        shippingFee: shippingFee ? parseInt(shippingFee) : (cur?.shippingFee ?? 0),
        supplierShippingFee: cur?.supplierShippingFee ?? null,
        freeThreshold: cur?.freeShippingThreshold ?? null,
      }, await getStoredMarginRates(), cur ? productDiscount(cur) : 0);
    }

    const product = await prisma.product.update({
      where: { id },
      data: {
        name, category: category || undefined,
        supplierPrice: supplierPrice ? parseInt(supplierPrice) : undefined,
        salePrice:     salePrice     ? parseInt(salePrice)     : undefined,
        shippingFee:   shippingFee   ? parseInt(shippingFee)   : undefined,
        // Skip margin when prices were not provided — preserves existing value.
        margin: computedMargin, keywords: keywords || undefined, description: description || undefined,
        // images/hasOptions/options use `?? undefined` so an unrelated PUT
        // (e.g. naver_*-only payload) leaves them intact instead of wiping
        // to []/false (2026-05-31 regression hardening).
        mainImage: mainImage || undefined,
        images: images ?? undefined,
        hasOptions: hasOptions ?? undefined,
        options: options || undefined, status: status || undefined,
        naver_title: naver_title ?? undefined, naver_keywords: naver_keywords ?? undefined,
        naver_description: naver_description ?? undefined, naver_brand: naver_brand ?? undefined,
        naver_manufacturer: naver_manufacturer ?? undefined, naver_origin: naver_origin ?? undefined,
        naver_material: naver_material ?? undefined, naver_color: naver_color ?? undefined,
        naver_size: naver_size ?? undefined, naver_weight: naver_weight ?? undefined,
        naver_care_instructions: naver_care_instructions ?? undefined,
        naver_warranty: naver_warranty ?? undefined, naver_certification: naver_certification ?? undefined,
        naver_tax_type: naver_tax_type ?? undefined, naver_gift_wrapping: naver_gift_wrapping ?? undefined,
        naver_as_info: naver_as_info ?? undefined, naver_delivery_info: naver_delivery_info ?? undefined,
        naver_exchange_info: naver_exchange_info ?? undefined, naver_refund_info: naver_refund_info ?? undefined,
        naver_min_order: naver_min_order ?? undefined, naver_max_order: naver_max_order ?? undefined,
        naver_adult_only: naver_adult_only ?? undefined, naver_parallel_import: naver_parallel_import ?? undefined,
        naver_custom_option_1: naver_custom_option_1 ?? undefined,
        naver_custom_option_2: naver_custom_option_2 ?? undefined,
        naver_custom_option_3: naver_custom_option_3 ?? undefined,
        naver_meta_tags: naver_meta_tags ?? undefined,
      },
      include: { supplier: true, user: { select: { id: true, name: true, email: true } } },
    });

    return NextResponse.json({ success: true, product, message: '상품이 수정되었습니다' });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
