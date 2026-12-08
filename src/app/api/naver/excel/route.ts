// POST /api/naver/excel
// Generates a Naver SmartStore bulk-upload Excel file using ExcelJS.
// Uses Prisma singleton (not Supabase client) to avoid schema permission issues.
//
// 2026-06-02 Phase P0-excel-gaps — 5 mapping fixes per
//   docs/handoff/HANDOFF_naver_excel_mapping_gaps_2026-06-02.md
//   F1 options[] -> optionType/optionNames/optionValues/optionPrices/optionStocks
//   F2 manufacturer -> naver_manufacturer first
//   F3 productName -> naver_title first (Lane 1 SoT)
//   F4 returnFee/exchangeFee fallback from naver_refund_info/naver_exchange_info text
//   F5 notice* columns mapped from productInfo* fields
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { generateNaverExcelBuffer } from '@/lib/excel/naverExcelJS';
import type { NaverProductData } from '@/lib/excel/naverExcel.types';
import { resolveEffectiveStock, type OptionStockRow } from '@/lib/products/effective-stock';
import { resolveAdditionalImages } from '@/lib/products/gallery-images';
import { sanitizeOptionValue, sanitizeOptionName } from '@/lib/naver/option-text-rules';
import { normalizeCustomerBenefit, benefitToExcelFields } from '@/lib/products/customer-benefit';

// ── F1 option transform ──────────────────────────────────────────────────
// DB shape (per Desktop 2026-06-02 실측):
//   optionName: '형태'  (group label, single group)
//   options:    [{name, qty, addPrice}, ...]
// Naver Excel spec (2026-03-19, per src/app/products/new/page.tsx 조합형):
//   optionType:   '조합형' | '단독형' | '직접입력형'
//   optionNames:  group names joined by '\n'
//   optionValues: comma within group, '\n' between groups
//   optionPrices: comma-separated, first group only (one per first-group value)
//   optionStocks: comma-separated, first group only
type OptionFields = Pick<NaverProductData, 'optionType' | 'optionNames' | 'optionValues' | 'optionPrices' | 'optionStocks'>;

// ── Primary source: product_options table ────────────────────────────────────
// This is the SAME source the API publish path reads (product-builder
// buildOptionInfo). The Excel engine previously read only the legacy Product
// columns (optionType/optionName/options), so a product whose options live in
// product_options (e.g. crawl-option-mapper output) produced 5 empty option
// cells while the API publish had full options — two divergent sources. Reading
// product_options first restores parity.
type ProductOptionsRel = {
  option_type?: string | null;
  option_names?: unknown;
  option_rows?: unknown;
} | null | undefined;
type ProductOptionsRow = { values?: unknown; value1?: unknown; value2?: unknown; stock?: unknown; price?: unknown; status?: unknown };

function buildFromProductOptions(po: ProductOptionsRel): OptionFields | null {
  if (!po) return null;
  const rows = Array.isArray(po.option_rows) ? (po.option_rows as ProductOptionsRow[]) : [];
  const names = Array.isArray(po.option_names) ? (po.option_names as unknown[]).map((n) => sanitizeOptionName(String(n))).filter(Boolean) : [];
  if (rows.length === 0 || names.length === 0) return null;

  const type = po.option_type === 'SINGLE' ? '단독형' : '조합형';
  const valOf = (row: ProductOptionsRow, i: number): string =>
    String((Array.isArray(row.values) ? row.values[i] : undefined) ?? (i === 0 ? row.value1 : row.value2) ?? '').trim();

  if (names.length === 1) {
    // Single axis (e.g. 향). One cell per value: comma-separated, deduped.
    const seen = new Set<string>();
    const vals: string[] = []; const prices: string[] = []; const stocks: string[] = [];
    for (const row of rows) {
      const v = sanitizeOptionValue(valOf(row, 0));
      if (!v || seen.has(v)) continue;
      seen.add(v);
      vals.push(v);
      prices.push(String(typeof row.price === 'number' ? row.price : Number(row.price) || 0));
      stocks.push(String(typeof row.stock === 'number' ? row.stock : Number(row.stock) || 999));
    }
    if (vals.length === 0) return null;
    return { optionType: type, optionNames: names[0], optionValues: vals.join(','), optionPrices: prices.join(','), optionStocks: stocks.join(',') };
  }

  // Multi-axis (>=2): distinct values per axis, '\n' between groups (Naver spec).
  // Prices/stocks are first-group-only per the verified Excel spec
  // (excel-generator.ts:61~69) — per-combination stock is not expressible here.
  const axes: string[][] = names.slice(0, 4).map(() => []);
  const seens = names.slice(0, 4).map(() => new Set<string>());
  for (const row of rows) {
    names.slice(0, 4).forEach((_, ai) => {
      const v = sanitizeOptionValue(valOf(row, ai));
      if (v && !seens[ai].has(v)) { seens[ai].add(v); axes[ai].push(v); }
    });
  }
  if (axes[0].length === 0) return null;
  return {
    optionType: type,
    optionNames: names.slice(0, axes.length).join('\n'),
    optionValues: axes.map((a) => a.join(',')).join('\n'),
    optionPrices: axes[0].map(() => '0').join(','),
    optionStocks: axes[0].map(() => '999').join(','),
  };
}

// ── Fallback: legacy Product.options column ───────────────────────────────────
type OptionEntry = { name?: string; qty?: number; addPrice?: number };
function buildFromLegacy(
  optionType: string | null | undefined,
  optionName: string | null | undefined,
  options: unknown,
): OptionFields {
  if (!Array.isArray(options) || options.length === 0) return {};
  const entries = (options as OptionEntry[]).filter((o) => o && typeof o.name === 'string' && o.name.trim());
  if (entries.length === 0) return {};
  const groupName = sanitizeOptionName(optionName ?? '');
  const values = entries.map((o) => sanitizeOptionValue(o.name as string)).filter(Boolean).join(',');
  const prices = entries.map((o) => String(typeof o.addPrice === 'number' ? o.addPrice : 0)).join(',');
  const stocks = entries.map((o) => String(typeof o.qty === 'number' ? o.qty : 0)).join(',');
  // Default to '조합형' since per-option qty/addPrice are tracked. Allow DB literal override.
  const type = (optionType && ['조합형', '단독형', '직접입력형'].includes(optionType)) ? optionType : '조합형';
  return { optionType: type, optionNames: groupName, optionValues: values, optionPrices: prices, optionStocks: stocks };
}

// product_options (API publish source) first; legacy Product columns as fallback.
function buildOptionFields(
  productOptions: ProductOptionsRel,
  legacyType: string | null | undefined,
  legacyName: string | null | undefined,
  legacyOptions: unknown,
): OptionFields {
  return buildFromProductOptions(productOptions) ?? buildFromLegacy(legacyType, legacyName, legacyOptions);
}

// ── F4 numeric fee extraction from free-text naver_refund_info / naver_exchange_info ──
// Heuristic: pick the first 3~6 digit number after stripping commas/spaces.
function extractFeeKrw(text: string | null | undefined): number | undefined {
  if (!text || typeof text !== 'string') return undefined;
  const cleaned = text.replace(/[,\s]/g, '');
  const m = cleaned.match(/(\d{3,6})/);
  return m ? Number(m[1]) : undefined;
}


export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const productIds: string[] = body.productIds;
    const directProducts: NaverProductData[] | undefined = body.products;

    // Direct products array path (no DB lookup needed)
    if (directProducts && directProducts.length > 0) {
      const buffer = await generateNaverExcelBuffer({ products: directProducts });
      const filename = `naver_products_${Date.now()}.xlsx`;
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${filename}"`,
        },
      });
    }

    if (!productIds || productIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'productIds are required' },
        { status: 400 }
      );
    }

    // Fetch via Prisma singleton — avoids Supabase RLS / schema permission issues
    const rows = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        supplier: { select: { name: true } },
        shipping_templates: { select: { naverTemplateNo: true, shippingFee: true, returnFee: true, exchangeFee: true, courierCode: true, shippingType: true } },
        // product_options = SAME option source the API publish path reads.
        // Without this include the Excel engine fell back to legacy Product
        // columns and emitted empty option cells (parity bug).
        product_options: true,
        // EFFECTIVE_STOCK_2026-09-21 (#51) — single most-recent snapshot per
        // product, used for no-option items (see resolveEffectiveStock below).
        // Product has no `stock` column, so this is the only real source for
        // a single-item (no options) product's quantity.
        inventorySnapshots: { orderBy: { polledAt: 'desc' }, take: 1, select: { qty: true } },
      },
    });

    if (!rows || rows.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No products found for given IDs' },
        { status: 404 }
      );
    }

    // Map Prisma Product rows to NaverProductData
    const products: NaverProductData[] = rows.map((p: any) => ({
      sellerProductCode:    p.sellerCode ?? p.sku ?? '',
      categoryId:           p.naverCategoryCode ?? '',
      // F3: naver_title is the Lane 1 SoT (intent-weighted, length-filled).
      // seoTitle/aiGeneratedTitle/name as fallback chain. DEBT-01 4-column
      // schema surgery deferred to P3 post-publish — short-term priority fix only.
      productName:          p.naver_title ?? p.seoTitle ?? p.aiGeneratedTitle ?? p.name ?? '',
      productStatus:        p.productStatus ?? undefined,
      price:                Number(p.salePrice) || 0,
      // NAVER_ENUM_FIX_2026-09-15 — 정확한 네이버 규격은 과세상품/면세상품/
      // 영세상품 3종뿐이다(실제 공식 템플릿 ExcelSaveTemplate_20260324.xlsx로
      // 재확인, 이전 주석의 '영세율'은 존재하지 않는 값이었음 — 실제 결함).
      // src/lib/naver/codes.ts의 TAX_TYPES도 이 값으로 통일했으므로, 이 정규화는
      // 신규(수정 전) 상품 데이터에 남아있을 수 있는 구값('과세'/'면세'/'영세')만
      // 방어적으로 흡수하고 신규 저장분은 애초에 정확한 값으로 들어온다.
      taxType: (() => {
        const t = p.taxType ?? '과세상품';
        if (t === '과세' || t === '과세상품') return '과세상품';
        if (t === '면세' || t === '면세상품') return '면세상품';
        if (t === '영세' || t === '영세상품' || t === '영세율') return '영세상품';
        return t;
      })(),
      // EFFECTIVE_STOCK_2026-09-21 (#51 근본수정) — Product.stock is not a real
      // DB column (Prisma schema has none), so `p.stock` was always undefined
      // here and every DB-lookup Excel export silently forced stock=999 for
      // every product regardless of actual availability. Two-branch rule
      // (대표님 지시, 2026-09-21): options present -> sum option_rows[].stock;
      // no options -> latest InventorySnapshot.qty (supplier/crawl poll),
      // excluding the #260 unknown-sentinel (-1). See effective-stock.ts.
      stock: resolveEffectiveStock({
        hasOptions: Array.isArray(p.product_options?.option_rows) && p.product_options.option_rows.length > 0,
        optionRows: p.product_options?.option_rows as OptionStockRow[] | undefined,
        latestSnapshotQty: p.inventorySnapshots?.[0]?.qty ?? null,
      }).stock,
      // F1: 5 option fields. product_options (API publish source) first, legacy
      // Product columns as fallback — keeps Excel and API publish in parity.
      ...buildOptionFields(p.product_options, p.optionType, p.optionName, p.options),
      mainImage:            p.mainImage ?? '',
      additionalImages:     (() => {
        const list = resolveAdditionalImages(p);
        return list.length > 0 ? list.join('\n') : undefined;
      })(),
      // description = HTML img tag pointing to detail page image
      // Naver accepts: <img src="URL"> or full HTML. Never plain text.
      description: (() => {
        const detailUrl = p.detail_image_url ?? p.aiGeneratedDesc ?? p.description ?? '';
        if (!detailUrl) return '';  // empty is better than wrong text
        // If it already looks like HTML, use as-is
        if (detailUrl.startsWith('<')) return detailUrl;
        // If it's a URL, wrap in img tag
        if (detailUrl.startsWith('http')) return `<img src="${detailUrl}">`;
        return detailUrl;
      })(),
      brand:                p.brand ?? undefined,
      // F2: naver_manufacturer first (seller-curated). Falls back to crawled.
      manufacturer:         p.naver_manufacturer ?? p.manufacturer ?? undefined,
      originCode:           p.originCode ?? undefined,
      deliveryTemplateCode: p.shipping_templates?.naverTemplateNo ?? p.deliveryTemplateCode ?? undefined,
      // F4: return/exchange fees — template first, then per-product, then
      // parsed from free-text naver_refund_info / naver_exchange_info as
      // last-resort fallback (e.g. text contains "7500").
      returnFee:   p.shipping_templates?.returnFee
        ?? p.returnShippingFee
        ?? extractFeeKrw(p.naver_refund_info)
        ?? undefined,
      exchangeFee: p.shipping_templates?.exchangeFee
        ?? p.exchangeShippingFee
        ?? extractFeeKrw(p.naver_exchange_info)
        ?? undefined,
      courierCode: p.shipping_templates?.courierCode ?? p.courierCode          ?? undefined,
      basicDeliveryFee: p.shipping_templates?.shippingFee ?? p.shippingFee     ?? undefined,
      // F5: 정보고시 individual cells from productInfo* (Desktop 후 충진 예정).
      // Template code (col 51) still primary; these are companion cells [52~55].
      noticeBrandName:     p.productInfoName     ?? p.naver_brand        ?? undefined,
      noticeModelName:     p.productInfoModel    ?? undefined,
      noticeManufacturer:  p.productInfoManufacturer ?? p.naver_manufacturer ?? undefined,
      asPhone:              p.asPhone ?? undefined,
      asGuide:              p.asInfo ?? undefined,
      // CUSTOMER_BENEFIT_2026-12-09 — saved discount / review points / installment.
      ...(p.customer_benefit ? benefitToExcelFields(normalizeCustomerBenefit(p.customer_benefit)) : {}),
      importer: p.importer_name ?? undefined,
    }));

    const buffer = await generateNaverExcelBuffer({ products });
    const filename = `naver_products_${Date.now()}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': buffer.byteLength.toString(),
      },
    });
  } catch (error: any) {
    console.error('[api/naver/excel] error:', error);
    return NextResponse.json(
      { success: false, error: error.message ?? 'Excel generation failed' },
      { status: 500 }
    );
  }
}
