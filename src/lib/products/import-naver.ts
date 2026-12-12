// src/lib/products/import-naver.ts
// ============================================================================
// NAVER_IMPORT_SHARED_2026-12-10 (E) — import of Naver store products into the
// app, shared by the manual picker (POST /api/products/import) and the daily
// cron step. Moved verbatim from the import route; behaviour is unchanged:
//   - existing naverProductId -> skipped
//   - seller code = app sku / supplier product no -> LINK the existing draft
//   - otherwise create a new IMPORTED product
// Plus the daily sync helpers (read-only Naver list + orphan marking, #409
// exception: mirroring a store deletion into the app is allowed).
// Naver write 0.
// ============================================================================

import { appStatusFromNaver, reconcilePublishedStatus } from './published-status';
import { prisma } from '@/lib/prisma';
import { getProduct, getChannelProduct, searchProducts } from '@/lib/naver/api-client';
import { writeLinkFields } from '@/lib/product-link';
import { NAVER_ORIGIN_CODES, originCodeLabel } from '@/lib/naver/naver-origin-codes';
import { Prisma } from '@prisma/client';
import { fromNaverCustomerBenefit } from '@/lib/products/customer-benefit';
import { parseSellerManagementCode, UNASSIGNED_SUPPLIER } from '@/lib/products/seller-code-parse';

/** Thrown when the app has no default user/supplier to attach imports to. */
export class ImportSetupError extends Error {}

export interface ImportResult {
  imported: Array<{ no: string; id: string; name: string }>;
  linked: Array<{ no: string; id: string; name: string }>;
  skipped: Array<{ no: string; reason: string }>;
  failed: Array<{ no: string; error: string }>;
  /** Items not attempted because the time budget ran out. */
  remaining: number;
}

export interface ImportItem {
  originProductNo?: string | number;
  channelProductNo?: string | number;
}

// Map a Naver statusType to the app's Product.status. X (2026-12-12): the
// rule lives in published-status.ts; unknown store states import as ACTIVE.
function mapStatus(statusType: string | null | undefined): string {
  return appStatusFromNaver(statusType) ?? 'ACTIVE';
}

function pickImageUrl(op: any): string | null {
  return (
    op?.images?.representativeImage?.url ??
    op?.images?.representativeImageUrl ??
    op?.representativeImage?.url ??
    null
  );
}

// #5/#6 — 가져온 상품이 씨앗심기(?edit=)로 열릴 때 재입력 없이 이어 쓸 수 있도록,
// Naver 원상품 상세에 이미 있는 정보는 가져오기 시점에 최대한 함께 저장한다.
// (씨앗심기 hydrate 자체는 정상 — 문제는 import가 name/salePrice/mainImage 외
// 전부 비워서 저장했던 것.)
function pickAdditionalImages(op: any): string[] {
  const opt = op?.images?.optionalImages;
  if (!Array.isArray(opt)) return [];
  return opt.map((i: any) => i?.url).filter((u: unknown): u is string => typeof u === 'string' && !!u);
}

function pickSellerTags(op: any): string[] {
  const tags = op?.detailAttribute?.seoInfo?.sellerTags;
  if (!Array.isArray(tags)) return [];
  return tags.map((t: any) => t?.text).filter((t: unknown): t is string => typeof t === 'string' && !!t);
}

// #1 (2026-08-11) — 원산지 미연동 근본수정. Product.originCode는 네이버
// originAreaCode와 **같은 코드표**(원산지코드.xls 518건, src/lib/naver/
// naver-origin-codes.ts)를 기준으로 검증된다(product-builder.ts
// OFFICIAL_ORIGIN_CODES 참조) — 코드체계가 다르다는 이전 가정은 틀렸으므로
// 변환 없이 그대로 저장해도 안전하다. 표에 없는 코드는 저장하지 않는다
// (스키마 default '0001'로 남겨 다음 라운드 정정 — 추측 저장 금지 #82).
const OFFICIAL_ORIGIN_CODE_SET = new Set(NAVER_ORIGIN_CODES.map((o) => o.code));
function pickOrigin(op: any): { originCode: string | undefined; naverOrigin: string | undefined; importerName: string | undefined } {
  const originAreaInfo = (op?.detailAttribute?.originAreaInfo ?? {}) as Record<string, any>;
  const rawCode = typeof originAreaInfo.originAreaCode === 'string' ? originAreaInfo.originAreaCode.trim() : '';
  const originCode = rawCode && OFFICIAL_ORIGIN_CODE_SET.has(rawCode) ? rawCode : undefined;
  const content = typeof originAreaInfo.content === 'string' && originAreaInfo.content.trim() ? originAreaInfo.content.trim() : undefined;
  const naverOrigin = content ?? (originCode ? originCodeLabel(originCode) : undefined);
  const importerName = typeof originAreaInfo.importer === 'string' && originAreaInfo.importer.trim() ? originAreaInfo.importer.trim() : undefined;
  return { originCode, naverOrigin, importerName };
}

// #2 (2026-08-12, docs/handoff/CODE_IMPORT_FIELD_COMPLETENESS_HANDOFF_2026-08-11.md)
// — AS 전화번호/안내. 실 getProduct() 응답으로 구조 확인(추측 아님): 원본
// afterServiceTelephoneNumber/afterServiceGuideContent 그대로 존재. asGuide는
// product-form-mapping.ts #150 별칭 그대로 Product.asInfo 컬럼에 저장한다
// (buildNaverProductPayload도 이 컬럼을 읽음 — product-builder.ts:1085).
function pickAfterService(op: any): { asPhone: string | undefined; asGuide: string | undefined } {
  const info = (op?.detailAttribute?.afterServiceInfo ?? {}) as Record<string, any>;
  const asPhone = typeof info.afterServiceTelephoneNumber === 'string' && info.afterServiceTelephoneNumber.trim()
    ? info.afterServiceTelephoneNumber.trim() : undefined;
  const asGuide = typeof info.afterServiceGuideContent === 'string' && info.afterServiceGuideContent.trim()
    ? info.afterServiceGuideContent.trim() : undefined;
  return { asPhone, asGuide };
}

// 브랜드 — 실 응답 구조 확인 결과 detailAttribute.naverShoppingSearchInfo.brandName에
// 있음(buildNaverProductPayload가 실제 PUT에 내보내지는 않고 내부 완결성 점수
// (calcAttributeCompleteness)에만 쓰는 필드라 우선순위상 naver_brand로 저장 —
// 다른 naver_* 접두 컬럼(naver_material 등)과 동일하게 "네이버에서 읽어온 값"
// 구역에 둔다. Product.brand(연산자 직접 입력)는 건드리지 않는다.
function pickBrand(op: any): string | undefined {
  const b = op?.detailAttribute?.naverShoppingSearchInfo?.brandName;
  return typeof b === 'string' && b.trim() ? b.trim() : undefined;
}

// 판매자 상품코드 — 실 응답 확인: detailAttribute.sellerCodeInfo.sellerManagementCode.
// buildNaverProductPayload가 실제 PUT에 내보내는 컬럼은 Product.sellerProductCode
// (product-builder.ts:1094) — Product.sku(내부 SKU, import가 이미 NAVER-{no}로
// 채움)와는 다른 컬럼이니 혼동 금지. 씨앗심기 폼의 "판매자 상품코드" 입력란은
// 현재 sku 컬럼에 저장되도록 배선돼 있어(product-form-mapping.ts) 이 임포트
// 값과 별개로 남는다 — 별개 이슈로 기록만(#340과 같은 패턴, 이번 스코프 아님).
function pickSellerCode(op: any): string | undefined {
  const code = op?.detailAttribute?.sellerCodeInfo?.sellerManagementCode;
  return typeof code === 'string' && code.trim() ? code.trim() : undefined;
}

// 단위가격(§4-A) — 실 6개 연동상품 전부 이 정책 비대상 카테고리라 실측 예시는
// 없었으나, unitPriceInfo는 우리가 PUT으로 보내는 것과 동일한 형(unitPriceYn/
// totalCapacityValue/unitCapacity/indicationUnit — product-builder.ts:1043-1055)을
// 네이버 API 공식문서가 대칭으로 정의(afterServiceInfo/sellerCodeInfo/
// originAreaInfo 전부 대칭 확인됨). 카테고리 비대상 상품은 그냥 undefined.
function pickUnitPrice(op: any): {
  unit_price_yn: boolean | undefined;
  unit_total_capacity: number | undefined;
  unit_capacity: number | undefined;
  unit_indication_unit: string | undefined;
} {
  const info = op?.detailAttribute?.unitPriceInfo as Record<string, any> | undefined;
  if (!info) return { unit_price_yn: undefined, unit_total_capacity: undefined, unit_capacity: undefined, unit_indication_unit: undefined };
  return {
    unit_price_yn: info.unitPriceYn === 'Y' ? true : (info.unitPriceYn === 'N' ? false : undefined),
    unit_total_capacity: typeof info.totalCapacityValue === 'number' ? info.totalCapacityValue : undefined,
    unit_capacity: typeof info.unitCapacity === 'number' ? info.unitCapacity : undefined,
    unit_indication_unit: typeof info.indicationUnit === 'string' && info.indicationUnit.trim() ? info.indicationUnit.trim() : undefined,
  };
}

// #4 — 마진 계산은 salePrice - instant_discount(원)를 실제 판매가로 쓴다
// (profitability/route.ts). 네이버 즉시할인(customerBenefit.immediateDiscountPolicy,
// PC 우선)을 읽어 원화 금액으로 환산해 그대로 세팅 — 안 하면 마진이 정가 기준으로 계산됨.
function pickInstantDiscountWon(op: any, salePrice: number): number | null {
  // 2026-12-09 — live GET verified discountMethod is an OBJECT ({value, unitType});
  // the old `?.[0]` always read undefined, so imported products got no discount.
  const raw = op?.customerBenefit?.immediateDiscountPolicy?.discountMethod;
  const method = Array.isArray(raw) ? raw[0] : raw;
  if (!method || typeof method.value !== 'number') return null;
  if (method.unitType === 'PERCENT') {
    return Math.floor(salePrice * Math.min(Math.max(method.value, 0), 100) / 100);
  }
  if (method.unitType === 'WON') {
    return Math.min(Math.max(method.value, 0), salePrice);
  }
  return null;
}

/**
 * Import the given Naver products. Per-item failures are reported, not thrown
 * (#82). `opts.deadline` (epoch ms) stops the loop early for the cron budget.
 */
export async function importNaverProducts(items: ImportItem[], opts: { deadline?: number } = {}): Promise<ImportResult> {
  // D-LINK-1 (2026-12-09): imports used to take `supplier.findFirst()` — every
  // imported listing was silently attributed to the oldest supplier
  // (gseller2022), poisoning supplier stats, shipping-template defaults and
  // source tracking. Resolve the real supplier from the seller code when it
  // carries one; otherwise attach an explicit "supplier to be confirmed"
  // placeholder that the work queue can surface.
  const suppliers = await prisma.supplier.findMany({ select: { id: true, abbr: true } });
  const supplierByAbbr = new Map(suppliers.map((sp) => [sp.abbr.toUpperCase(), sp.id]));
  const placeholder = await prisma.supplier.upsert({
    where: { code: UNASSIGNED_SUPPLIER.code },
    update: {},
    create: {
      code: UNASSIGNED_SUPPLIER.code,
      abbr: UNASSIGNED_SUPPLIER.abbr,
      // "공급사 확인 필요" (supplier to be confirmed)
      name: '\uACF5\uAE09\uC0AC \uD655\uC778 \uD544\uC694',
      platformCode: 'ETC',
      active: true,
    },
    select: { id: true },
  });
  const defaultSupplier = placeholder;
  const defaultUser = await prisma.user.findFirst();
  if (!defaultSupplier || !defaultUser) {
    throw new ImportSetupError('기본 공급사/사용자가 없어 임포트할 수 없습니다.');
  }

  const imported: Array<{ no: string; id: string; name: string }> = [];
  const skipped: Array<{ no: string; reason: string }> = [];
  const linked: Array<{ no: string; id: string; name: string }> = [];
  const failed: Array<{ no: string; error: string }> = [];

  let remaining = 0;
  for (let i = 0; i < items.length; i++) {
    // Time budget (cron): stop before the next per-item Naver GET and report
    // how many were left for the next run.
    if (opts.deadline && Date.now() > opts.deadline) { remaining = items.length - i; break; }
    const raw = items[i];
    let channelNo = raw?.channelProductNo != null ? String(raw.channelProductNo) : null;
    let originNo = raw?.originProductNo != null ? String(raw.originProductNo) : null;
    const label = originNo ?? channelNo ?? '(번호 없음)';

    try {
      // Normalize a manual channel number to its origin number.
      if (!originNo && channelNo) {
        const ch = await getChannelProduct(channelNo);
        originNo = String(
          ch?.originProductNo ??
          ch?.originProduct?.originProductNo ??
          ch?.originProduct?.no ??
          '',
        ) || null;
        if (!originNo) {
          failed.push({ no: label, error: '원상품번호(originProductNo)를 확인할 수 없습니다.' });
          continue;
        }
      }
      if (!originNo) {
        failed.push({ no: label, error: '상품번호가 비어 있습니다.' });
        continue;
      }

      // Dedup — naverProductId is the mapping key (= originProductNo).
      const existing = await prisma.product.findFirst({
        where: { naverProductId: originNo },
        select: { id: true },
      });
      if (existing) {
        skipped.push({ no: originNo, reason: '이미 연동됨' });
        continue;
      }

      // Fetch full detail and map to the app schema.
      const detail = await getProduct(originNo);
      const op = detail?.originProduct ?? {};
      const name: string = typeof op.name === 'string' && op.name ? op.name : `네이버 상품 ${originNo}`;
      const salePrice = Number.isFinite(op?.salePrice) ? Number(op.salePrice) : 0;
      const modifiedDate: string | null = op?.modifiedDate ?? detail?.modifiedDate ?? null;
      const instantDiscount = pickInstantDiscountWon(op, salePrice);
      const description: string | undefined =
        typeof op?.detailContent === 'string' && op.detailContent.trim() ? op.detailContent : undefined;
      const naverCategoryCode: string | undefined =
        typeof op?.leafCategoryId === 'string' && op.leafCategoryId ? op.leafCategoryId : undefined;
      const additionalImages = pickAdditionalImages(op);
      const sellerTags = pickSellerTags(op);
      const { originCode, naverOrigin, importerName } = pickOrigin(op);
      const { asPhone, asGuide } = pickAfterService(op);
      const naverBrand = pickBrand(op);
      const sellerProductCode = pickSellerCode(op);
      const parsedCode = parseSellerManagementCode(sellerProductCode);
      const unitPrice = pickUnitPrice(op);

      // D-LINK-1 (2026-12-09): a product authored in the app and uploaded by
      // Excel has no naverProductId, so the old dedup (naverProductId only)
      // created a DUPLICATE. Match it by the seller code (= app sku) or by the
      // recovered supplier product number, and LINK the existing row instead:
      // write only Naver-side facts (ids, status, benefit), never overwrite the
      // seller's app content (name, images, detail, SEO).
      const sameCode = await prisma.product.findFirst({
        where: {
          naverProductId: null,
          OR: [
            ...(sellerProductCode ? [{ sku: sellerProductCode }] : []),
            ...(parsedCode.supplierProductCode ? [{ supplier_product_code: parsedCode.supplierProductCode }] : []),
          ],
        },
        select: { id: true, name: true },
      });
      if (sameCode && (sellerProductCode || parsedCode.supplierProductCode)) {
        await prisma.product.update({
          where: { id: sameCode.id },
          data: {
            naverProductId: originNo,
            naver_status_type: typeof op?.statusType === 'string' ? op.statusType : null,
            status: mapStatus(op?.statusType),
            ...(instantDiscount !== null ? { instant_discount: instantDiscount } : {}),
            ...(op?.customerBenefit ? { customer_benefit: fromNaverCustomerBenefit(op.customerBenefit) as unknown as Prisma.InputJsonValue } : {}),
          },
        });
        linked.push({ no: originNo, id: sameCode.id, name: sameCode.name });
        continue;
      }

      const created = await prisma.product.create({
        data: {
          name,
          salePrice,
          supplierPrice: 0,      // unknown for an imported listing (no cost basis)
          margin: 0,             // recomputed once a supplier cost is entered
          sku: `NAVER-${originNo}`,
          supplierId: (parsedCode.supplierAbbr && supplierByAbbr.get(parsedCode.supplierAbbr.toUpperCase())) || defaultSupplier.id,
          // Supplier product number recovered from the seller code -> enables
          // inventory polling and source-gone detection for imported listings.
          ...(parsedCode.supplierProductCode ? { supplier_product_code: parsedCode.supplierProductCode } : {}),
          // The poller routes each product to its platform adapter by this
          // column (NULL defaults to DMM). An OwnerClan code polled as DMM
          // reads as "missing" forever and would be falsely flagged source-gone.
          ...(parsedCode.supplierProductCode && parsedCode.platform ? { supplier_platform_code: parsedCode.platform } : {}),
          userId: defaultUser.id,
          naverProductId: originNo,
          status: mapStatus(op?.statusType),
          mainImage: pickImageUrl(op),
          naver_status_type: typeof op?.statusType === 'string' ? op.statusType : null,
          instant_discount: instantDiscount,
          // D-NAVER-2 — mirror Naver benefit settings so seed planting shows (and re-sends) them.
          ...(op?.customerBenefit ? { customer_benefit: fromNaverCustomerBenefit(op.customerBenefit) as unknown as Prisma.InputJsonValue } : {}),
          description,
          naverCategoryCode,
          images: additionalImages,
          tags: sellerTags.length > 0 ? sellerTags : undefined,
          originCode,
          naver_origin: naverOrigin,
          importer_name: importerName,
          // #2 (2026-08-12, 결과 문서: CODE_IMPORT_FIELD_COMPLETENESS_2026-08-11.md)
          // — 갭 목록 10건 중 실제로 네이버 응답에 존재해 복구 가능한 5건
          // (asPhone/asGuide/brand/sellerCode/unitPrice). 나머지 5건
          // (detailImages/detailImageUrl/hookPhrase/keywords/shippingTemplateId)은
          // 결과 문서에 사유와 함께 화이트리스트 제외로 기록 — 추측 매핑 금지.
          asPhone,
          asInfo: asGuide,
          naver_brand: naverBrand,
          sellerProductCode,
          unit_price_yn: unitPrice.unit_price_yn,
          unit_total_capacity: unitPrice.unit_total_capacity,
          unit_capacity: unitPrice.unit_capacity,
          unit_indication_unit: unitPrice.unit_indication_unit,
        },
        select: { id: true },
      });

      // Link metadata — guarded (no-op until the ALTER lands).
      await writeLinkFields(created.id, {
        source: 'IMPORTED',
        channelProductNo: channelNo,
        linkStatus: 'LINKED',
        naverModifiedAt: modifiedDate,
        lastSyncedAt: new Date().toISOString(),
        syncState: 'SYNCED',
      });

      imported.push({ no: originNo, id: created.id, name });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '알 수 없는 오류';
      failed.push({ no: label, error: msg });
    }
  }

  return { imported, linked, skipped, failed, remaining };
}

// ── Daily store sync (E, 2026-12-10) ──────────────────────────────────────
// Read the whole store list with the bulk search (4 calls for ~400 products,
// never one call per product — the 12-10 cron timeout), import origin numbers
// the app does not have, and mirror store deletions as naver_status_type
// 'DELETED' (restored to the real status if the product shows up again).

/** Every status the search accepts except deletion (verified live 2026-12-10). */
export const NAVER_LISTED_STATUSES = [
  'SALE', 'OUTOFSTOCK', 'SUSPENSION', 'CLOSE', 'PROHIBITION', 'WAIT', 'UNADMISSION', 'REJECTION',
];
export const ORPHAN_STATUS = 'DELETED';
const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 30;            // 3,000 products — far above the store size
const IMPORT_MAX_PER_RUN = 25;        // one Naver GET each; the rest waits a day
// Safety valve: if a run would mark more than this share of linked products as
// deleted, the list read is suspect (partial response, API change) — mark none.
const ORPHAN_MAX_SHARE = 0.1;
const ORPHAN_MIN_ALLOWED = 10;

export interface StoreListing {
  complete: boolean;
  reason: string | null;
  total: number;
  statusByOrigin: Map<string, string>;
}

/** Read every listed store product (origin no -> statusType). Read-only. */
export async function listStoreOrigins(deadline?: number): Promise<StoreListing> {
  const statusByOrigin = new Map<string, string>();
  let total = 0;
  for (let page = 1; page <= LIST_MAX_PAGES; page++) {
    if (deadline && Date.now() > deadline) return { complete: false, reason: 'time budget', total, statusByOrigin };
    let raw: any;
    try {
      raw = await searchProducts({ page, size: LIST_PAGE_SIZE, productStatusTypes: NAVER_LISTED_STATUSES });
    } catch (e) {
      return { complete: false, reason: `search page ${page}: ${e instanceof Error ? e.message.slice(0, 80) : String(e)}`, total, statusByOrigin };
    }
    total = Number(raw?.totalElements ?? 0);
    const contents: any[] = Array.isArray(raw?.contents) ? raw.contents : [];
    for (const c of contents) {
      const ch = Array.isArray(c?.channelProducts) ? c.channelProducts[0] : null;
      const origin = c?.originProductNo ?? ch?.originProductNo;
      if (origin == null) continue;
      statusByOrigin.set(String(origin), String(ch?.statusType ?? c?.statusType ?? 'UNKNOWN'));
    }
    const totalPages = Number(raw?.totalPages ?? 1);
    if (contents.length === 0 || page >= totalPages) break;
  }
  // Complete only when we hold as many distinct products as Naver reports.
  const complete = total > 0 && statusByOrigin.size >= total;
  return { complete, reason: complete ? null : `listed ${statusByOrigin.size} of ${total}`, total, statusByOrigin };
}

export interface DailyImportResult {
  listed: number;
  listComplete: boolean;
  listReason: string | null;
  newFound: number;
  imported: number;
  linked: number;
  failed: Array<{ no: string; error: string }>;
  importRemaining: number;
  markedDeleted: number;
  restored: number;
  /** X: linked products whose store status changed since the last import. */
  storeStatusUpdated: number;
  /** X: published products whose app status was aligned to the store status. */
  appStatusFixed: number;
  orphanSkippedReason: string | null;
  dryRun: boolean;
  /** dryRun only: what would change. */
  preview?: { newOrigins: string[]; toMark: string[]; toRestore: string[] };
}

/**
 * Daily step: import new store products and mirror store deletions.
 * Counts in the result are the actual increments (#398), not "ok" flags.
 * dryRun reads Naver and the DB only and reports what would change.
 */
export async function runDailyNaverImport(opts: { deadline?: number; dryRun?: boolean } = {}): Promise<DailyImportResult> {
  const dryRun = opts.dryRun === true;
  const listing = await listStoreOrigins(opts.deadline);
  const res: DailyImportResult = {
    listed: listing.statusByOrigin.size,
    listComplete: listing.complete,
    listReason: listing.reason,
    newFound: 0, imported: 0, linked: 0, failed: [], importRemaining: 0,
    markedDeleted: 0, restored: 0, storeStatusUpdated: 0, appStatusFixed: 0, orphanSkippedReason: null, dryRun,
  };
  if (listing.statusByOrigin.size === 0) {
    res.orphanSkippedReason = 'store list empty or unreadable';
    return res;
  }

  const appLinked = await prisma.product.findMany({
    where: { naverProductId: { not: null } },
    select: { id: true, naverProductId: true, naver_status_type: true },
  });
  const appOrigins = new Set(appLinked.map((p) => p.naverProductId as string));

  // 1) New store products -> import (dedup/link logic is the shared importer's).
  const newOrigins = Array.from(listing.statusByOrigin.keys()).filter((no) => !appOrigins.has(no));
  res.newFound = newOrigins.length;

  // 2) Orphans: linked in the app, absent from a COMPLETE store list.
  const toMark = listing.complete
    ? appLinked.filter((p) => !listing.statusByOrigin.has(p.naverProductId as string) && p.naver_status_type !== ORPHAN_STATUS)
    : [];
  const toRestore = appLinked.filter((p) => p.naver_status_type === ORPHAN_STATUS && listing.statusByOrigin.has(p.naverProductId as string));
  // X: store status moved (e.g. SALE -> OUTOFSTOCK) on a linked, non-orphan row.
  const toRefresh = appLinked.filter((p) => {
    if (p.naver_status_type === ORPHAN_STATUS) return false;
    const now = listing.statusByOrigin.get(p.naverProductId as string);
    return !!now && now !== p.naver_status_type;
  });
  const orphanCap = Math.max(ORPHAN_MIN_ALLOWED, Math.floor(appLinked.length * ORPHAN_MAX_SHARE));
  if (!listing.complete) res.orphanSkippedReason = `store list incomplete (${listing.reason})`;
  else if (toMark.length > orphanCap) res.orphanSkippedReason = `${toMark.length} orphans exceeds safety cap ${orphanCap}`;

  if (dryRun) {
    res.preview = {
      newOrigins: newOrigins.slice(0, 50),
      toMark: res.orphanSkippedReason ? [] : toMark.map((p) => p.naverProductId as string),
      toRestore: toRestore.map((p) => p.naverProductId as string),
    };
    res.storeStatusUpdated = toRefresh.length;
    res.appStatusFixed = (await reconcilePublishedStatus({ dryRun: true })).fixed;
    return res;
  }

  if (newOrigins.length > 0) {
    const batch = newOrigins.slice(0, IMPORT_MAX_PER_RUN);
    try {
      const r = await importNaverProducts(batch.map((no) => ({ originProductNo: no })), { deadline: opts.deadline });
      res.imported = r.imported.length;
      res.linked = r.linked.length;
      res.failed = r.failed;
      res.importRemaining = r.remaining + (newOrigins.length - batch.length);
    } catch (e) {
      res.failed = [{ no: '*', error: e instanceof Error ? e.message.slice(0, 120) : String(e) }];
    }
  }

  if (!res.orphanSkippedReason && toMark.length > 0) {
    const r = await prisma.product.updateMany({
      // No `not` filter here: Prisma's `not` drops NULL rows (most imports).
      where: { id: { in: toMark.map((p) => p.id) } },
      data: { naver_status_type: ORPHAN_STATUS },
    });
    res.markedDeleted = r.count;
  }
  for (const p of toRestore) {
    const status = listing.statusByOrigin.get(p.naverProductId as string);
    if (!status) continue;
    try {
      await prisma.product.update({ where: { id: p.id }, data: { naver_status_type: status } });
      res.restored += 1;
    } catch {
      // Per-row best effort; reported via the count.
    }
  }
  // X: refresh moved store statuses, then align every published app status
  // (published-status.ts). App DB only; the store is never written (#409).
  for (const p of toRefresh) {
    const status = listing.statusByOrigin.get(p.naverProductId as string);
    if (!status) continue;
    try {
      await prisma.product.update({ where: { id: p.id }, data: { naver_status_type: status } });
      res.storeStatusUpdated += 1;
    } catch {
      // Per-row best effort; reported via the count.
    }
  }
  try {
    res.appStatusFixed = (await reconcilePublishedStatus()).fixed;
  } catch (e) {
    res.failed.push({ no: 'status-align', error: e instanceof Error ? e.message.slice(0, 120) : String(e) });
  }
  return res;
}
