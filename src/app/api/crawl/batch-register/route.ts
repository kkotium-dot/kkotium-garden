// src/app/api/crawl/batch-register/route.ts
// Batch register sourcing shelf items as DRAFT products
// POST body: { ids: string[], markupRate?: number }
// - ids: crawl_log IDs to register
// - markupRate: sale price multiplier (default 1.3 = 30% markup)
// Returns: { success, created, skipped, errors }

import { NextRequest, NextResponse } from 'next/server';
import { sourceRefFromUrl, standardSellerCode } from '@/lib/sources/url-resolver';
import { prisma } from '@/lib/prisma';
import { storedMarginPct } from '@/lib/products/product-margin';
import { getStoredMarginRates } from '@/lib/seller-grade.server';
import { mapCrawlOptions } from '@/lib/sources/crawl-option-mapper';
import { getCachedMapping } from '@/lib/dome-category-cache';
import { resolveNaverCategoryCode } from '@/lib/naver/category-code-resolve';

export const dynamic = 'force-dynamic';

function sanitize(s: string | null | undefined): string {
  return (s || '').replace(/[\x00-\x1F\x7F]/g, ' ').replace(/"/g, "'").trim();
}

function generateSku(name: string, index: number): string {
  const prefix = name
    .replace(/[^a-zA-Z0-9가-힣]/g, '')
    .slice(0, 6)
    .toUpperCase();
  return `BATCH-${prefix}-${Date.now()}-${index}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body.ids) ? body.ids : [];
    const markupRate: number = typeof body.markupRate === 'number' ? body.markupRate : 1.3;

    if (ids.length === 0) {
      return NextResponse.json({ success: false, error: 'No IDs provided' }, { status: 400 });
    }
    if (ids.length > 20) {
      return NextResponse.json({ success: false, error: 'Max 20 items per batch' }, { status: 400 });
    }

    // Fetch crawl_logs
    const crawlItems = await (prisma as any).crawlLog.findMany({
      where: { id: { in: ids }, sourcingStatus: { in: ['SOURCED', 'PENDING'] } },
    });

    // Resolve default supplier + user
    const defaultSupplier = await prisma.supplier.findFirst();
    const defaultUser     = await prisma.user.findFirst();

    if (!defaultSupplier || !defaultUser) {
      return NextResponse.json({ success: false, error: 'No supplier or user in DB' }, { status: 400 });
    }

    const created: string[] = [];
    const skipped: string[] = [];
    const errors:  Array<{ id: string; error: string }> = [];

    let marginRates: Awaited<ReturnType<typeof getStoredMarginRates>> | undefined;
    for (let i = 0; i < crawlItems.length; i++) {
      const item = crawlItems[i];
      try {
        const name          = sanitize(item.name);
        if (!name) { skipped.push(item.id); continue; }

        const supplierPrice = Number(item.supplierPrice || item.supplier_price || 0);
        if (supplierPrice <= 0) { skipped.push(item.id); continue; }

        const salePrice   = Math.ceil(supplierPrice * markupRate / 100) * 100; // round up to nearest 100
        const imgs        = Array.isArray(item.images) ? item.images as string[] : [];
        const mainImage   = imgs[0] || null;
        // SHIPFEE-PARSE: an unknown supplier fee is not stored as 3,000 (the
        // column is NOT NULL), so the item is left for manual registration.
        const rawShipFee = item.shipFee ?? item.ship_fee;
        if (rawShipFee == null) {
          errors.push({ id: item.id, error: '공급사 배송비를 확인할 수 없어요 — 씨앗심기에서 배송비를 넣고 등록해 주세요' });
          continue;
        }
        const shippingFee = Number(rawShipFee);
        // MARGIN-FIX: the stored margin follows the single rule (was gross, no
        // fee or shipping). The crawled fee is both what the supplier charges and
        // what the buyer is charged here (shippingFee), shipping_fee_type 'paid'.
        // MARGIN-FIX-2: a new crawled product has no instant discount yet (0).
        marginRates ??= await getStoredMarginRates();
        const margin      = storedMarginPct(supplierPrice, salePrice, { shippingFeeType: 'paid', shippingFee, supplierShippingFee: shippingFee }, marginRates);
        const sku         = generateSku(name, i);

        // Map crawled options onto BOTH stores (root-cause fix: the promotion
        // step previously dropped crawl_logs.options entirely). Null ⇒ no usable
        // options ⇒ keep hasOptions=false and write no product_options row.
        const mapped = mapCrawlOptions(item.options);
        // P (2026-12-12): supplier reference from the stored source URL
        // (Domeggook URL or the OwnerClan product URL the crawl routes store),
        // so the product is polled and auto-assigned to its real supplier.
        const ref = sourceRefFromUrl(item.url);
        const owcSellerCode = ref?.platform === 'OWC' ? standardSellerCode(ref) : null;
        const owcCodeFree = owcSellerCode
          ? !(await prisma.product.findFirst({ where: { sellerProductCode: owcSellerCode }, select: { id: true } }))
          : false;

        // CAT-E: crawl_logs holds the supplier's category code.
        const supplierCatCode = sanitize(item.categoryCode ?? item.category_code);
        const naverCategoryCode = resolveNaverCategoryCode(
          supplierCatCode,
          supplierCatCode ? await getCachedMapping('dome_code', supplierCatCode).catch(() => null) : null,
        );

        // Create the product + (when present) its product_options row atomically
        // so the publish gate (Product.options) and the register payload
        // (product_options) never diverge.
        const product = await prisma.$transaction(async (tx) => {
          const created = await tx.product.create({
            data: {
              name,
              sku,
              category:          'uncategorized',
              naverCategoryCode,
              salePrice,
              supplierPrice,
              margin,
              status:            'DRAFT',
              brand:             '꽃틔움',
              manufacturer:      ref?.platform === 'OWC' ? '\uC624\uB108\uD074\uB79C \uACF5\uAE09\uC0AC' : '도매매 공급사',
              originCode:        '0200037',
              shippingFee,
              supplierShippingFee: shippingFee,
              images:            imgs,
              mainImage,
              aiScore:           0,
              supplierId:        defaultSupplier.id,
              userId:            defaultUser.id,
              ...(mapped ? mapped.productFields : {}),
              ...(ref ? { supplier_platform_code: ref.platform, supplier_product_code: ref.productNo } : {}),
              ...(owcSellerCode && owcCodeFree ? { sellerProductCode: owcSellerCode } : {}),
            },
          });

          if (mapped) {
            await tx.product_options.create({
              data: {
                product_id:   created.id,
                option_type:  mapped.productOptions.option_type,
                option_names: mapped.productOptions.option_names,
                option_rows:  mapped.productOptions.option_rows,
              },
            });
          }

          // Link crawl_log to created product and mark as REGISTERED
          await (tx as any).crawlLog.update({
            where: { id: item.id },
            data:  { sourcingStatus: 'REGISTERED', productId: created.id },
          });

          return created;
        });

        created.push(product.id);
      } catch (e) {
        errors.push({ id: item.id, error: e instanceof Error ? e.message.slice(0, 80) : String(e) });
      }
    }

    return NextResponse.json({
      success: true,
      created: created.length,
      skipped: skipped.length,
      errors:  errors.length,
      productIds: created,
      details: errors.length > 0 ? errors : undefined,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
