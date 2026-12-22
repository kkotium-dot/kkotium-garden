// src/lib/sources/domemae-adapter.ts
// ============================================================================
// DomemaeAdapter - SourceAdapter implementation for Domeggook/Domemae
// ============================================================================
//
// Source: Domeggook OpenAPI v4.5 (https://domeggook.com/ssl/api/)
// Docs:   https://docs.channel.io/domeggook_api/ko
// Rate:   180 calls/min, 15,000 calls/day
// Channel: domeggook (dome) and domemae (supply) share one API key
//
// This adapter migrates the inline parsing logic that previously lived in
// src/app/api/crawler/domemae/route.ts. The route file now delegates to
// this adapter; external API contract remains unchanged.
//
// Sprint 6.5 scope:
//   - getItemDetail() is the primary use case (single product crawling)
//   - getMinQuantity() is implemented for the minq=1 filter
//   - searchItems(), getInventory(), getCategories() are scaffolded but
//     throw NotImplementedError until Sprint 6 enables them
//   - placeOrder() requires Private API; throws until Sprint 8
// ============================================================================

import { prisma } from '@/lib/prisma';
import {
  SourceAdapter,
  ItemDetail,
  CrawledOption,
  SearchFilter,
  ItemListResult,
  ItemSummary,
  InventorySnapshot,
  Category,
  OrderRequest,
  OrderResult,
  SourceAdapterError,
  notImplemented,
  INV_STATUS_ERROR,
} from './source-adapter';

// ----------------------------------------------------------------------------
// Constants
// ----------------------------------------------------------------------------

const DOMEGGOOK_API = 'https://domeggook.com/ssl/api/';
// Domeggook error messages (errors.dmessage), measured live 2026-12-09.
const DOME_MSG_NOT_ON_SALE = '\uD310\uB9E4\uC911\uC774 \uC544\uB2D9\uB2C8\uB2E4'; // "item is not on sale"
const DOME_MSG_NOT_FOUND = '\uC874\uC7AC\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4'; // "does not exist"
const DOME_MSG_BAD_NO = '\uC798\uBABB\uB41C \uC0C1\uD488\uBC88\uD638'; // "invalid product number"
// Inventory snapshot status values for items the bulk call could not read.
export const INV_STATUS_NOT_ON_SALE = 'not_on_sale';
export const INV_STATUS_NOT_FOUND = 'not_found';
const PLATFORM_CODE = 'DMM';
const PLATFORM_NAME = 'domeggook(domemae)';
const FETCH_TIMEOUT_MS = 15_000;

// ----------------------------------------------------------------------------
// Helpers (migrated from route.ts)
// ----------------------------------------------------------------------------

/**
 * Extract a numeric product number from common URL formats.
 * Returns null when no recognizable product number is present.
 */
export function extractProductNo(url: string): string | null {
  // domeme.domeggook.com/s/12345678
  const shortMatch = url.match(/\/s\/(\d{6,10})/);
  if (shortMatch) return shortMatch[1];
  // domeggook.com/...?uid=12345678 or no=12345678
  const uidMatch = url.match(/[?&](?:uid|no)=(\d{6,10})/);
  if (uidMatch) return uidMatch[1];
  // bare number
  if (/^\d{6,10}$/.test(url.trim())) return url.trim();
  return null;
}

/**
 * Parse price.supply which can be int or "1+3800|20+3500" string.
 * For tiered pricing returns the lowest tier (minimum order price).
 */
export function parseSupplyPrice(val: unknown): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const first = val.split('|')[0];
    const price = parseInt(first.split('+')[1] ?? first, 10);
    return isNaN(price) ? 0 : price;
  }
  return 0;
}

/**
 * Parse shipping fee from the deli object. Defaults to 3000 when unknown
 * to match the previous route.ts behavior.
 */
export function parseShipFee(deli: Record<string, unknown> | undefined): number {
  if (!deli) return 3000;
  const supply = deli.supply as Record<string, unknown> | undefined;
  const dome = deli.dome as Record<string, unknown> | undefined;
  const src = supply ?? dome;
  if (!src) return 3000;
  if (src.type === '\uBB34\uB8CC\uBC30\uC1A1') return 0; // 무료배송
  const fee = src.fee;
  if (typeof fee === 'number') return fee;
  if (typeof fee === 'string') {
    const n = parseInt(fee, 10);
    return isNaN(n) ? 3000 : n;
  }
  return 3000;
}

/**
 * Parse options from the selectOpt JSON string. Returns structured data
 * suitable for ItemDetail.options.
 */
// OPTION_FIELDNAME_FIX_2026-09-15 (원본메모: "옵션가 인식이 제대로 안됨,
// 전체 크롤링→씨앗심기→네이버엑셀 워크플로우 재점검") — 실측+확실한 출처
// 교차검증으로 확정된 결함: 이 함수가 존재하지 않는 필드명 addprice를
// 읽고 있어 모든 크롤 옵션의 추가금이 예외 없이 0으로 저장되고 있었다
// (DB 실측: 10개 상품·27개 옵션행 전수가 addPrice:0).
//
// 출처 교차검증(도매매 자체 문서에 selectOpt 내부 필드 스키마가 없어
// "별도 문서 참고요망"으로만 안내됨 — docs.channel.io/domeggook_api
// 상품상세정보 문서 확인. 실제 필드 스키마는 도매매 API를 실사용하는
// 제3자 오픈소스 파서의 테스트 픽스처로 교차확인: github.com/mydoglichy/
// product-data-collector PR#62, test_parsing.py의
// test_detail_parser_maps_select_options_from_json_string — 실제
// selectOpt.data 원소 구조가 {name, dom, domPrice, sup, supPrice, sam,
// samPrice, qty, hid, hash} 임을 명시적 테스트로 검증).
//
// 이 프로젝트는 도매매(supply) 채널만 쓴다(위 parseSupplyPrice/
// item.price?.supply 참조, market='domemae'=supply) — 따라서 옵션
// 추가금도 dome채널의 domPrice가 아니라 supply채널의 supPrice를 읽어야
// 정확하다. 하위호환: 과거 크롤 데이터가 혹시 addprice로 저장됐을 가능성
// 대비, supPrice -> addprice 순으로 폴백.
export function parseOptions(selectOpt: string | undefined): CrawledOption[] {
  if (!selectOpt) return [];
  try {
    const parsed = JSON.parse(selectOpt) as {
      data?: Record<
        string,
        {
          name?: string;
          hid?: string | number;
          qty?: string | number;
          supPrice?: string | number;
          domPrice?: string | number;
          addprice?: string | number; // legacy fallback only — not a real API field
        }
      >;
      type?: string;
    };
    if (parsed.data) {
      return Object.values(parsed.data)
        .filter((o) => String(o.hid ?? '0') !== '1') // exclude hidden
        .map((o) => ({
          name: o.name?.trim() ?? '',
          qty: parseInt(String(o.qty ?? '0'), 10) || 0,
          addPrice: parseInt(String(o.supPrice ?? o.domPrice ?? o.addprice ?? '0'), 10) || 0,
        }))
        .filter((o) => o.name)
        .slice(0, 30);
    }
  } catch {
    // ignore parse errors
  }
  return [];
}

/**
 * Parse basis.minq from getItemView. Domeggook returns this as number or
 * numeric string; values <= 0 or NaN are treated as no MOQ (returns 1).
 */
export function parseMinq(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
    return Math.floor(val);
  }
  if (typeof val === 'string') {
    const n = parseInt(val.trim(), 10);
    if (Number.isFinite(n) && n >= 1) return n;
  }
  return 1;
}

/**
 * Read the Domeggook API key from store_settings. Returns null when missing.
 */
async function getApiKey(): Promise<string | null> {
  try {
    const rows = await prisma.$queryRaw<{ domeggook_api_key: string }[]>`
      SELECT domeggook_api_key FROM store_settings WHERE id = 'default' LIMIT 1
    `;
    const key = rows[0]?.domeggook_api_key?.trim();
    return key || null;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// B-8: gallery image extraction from desc.contents
// ----------------------------------------------------------------------------

const IMG_SRC_RE = /<img[^>]+src\s*=\s*["']([^"']+)["']/gi;
const ABSOLUTE_HTTP_RE = /^https?:\/\//i;
// Reject thumbnail-sized variants (Naver _stt_330, _stt_500, etc.) and tiny GIFs.
const THUMB_TAG_RE = /_stt_\d{1,3}\b|_thumb\b|\.gif(\?|$)/i;

function extractGalleryImages(html: string): string[] {
  if (!html || typeof html !== 'string') return [];
  const urls: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = IMG_SRC_RE.exec(html)) !== null) {
    const src = match[1]?.trim();
    if (!src || !ABSOLUTE_HTTP_RE.test(src)) continue;
    if (THUMB_TAG_RE.test(src)) continue;
    urls.push(src);
  }
  return urls;
}

function dedupeImages(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    if (!u) continue;
    if (seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

function stripHtmlToText(html: string): string {
  if (!html || typeof html !== 'string') return '';
  const text = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > 2000 ? text.slice(0, 2000) : text;
}

// ----------------------------------------------------------------------------
// Adapter implementation
// ----------------------------------------------------------------------------

export class DomemaeAdapter implements SourceAdapter {
  readonly platformCode = PLATFORM_CODE;
  readonly platformName = PLATFORM_NAME;

  /**
   * 1. Single item detail via getItemView ver 4.5.
   * This is the primary use case and is fully migrated from route.ts.
   */
  async getItemDetail(productNo: string): Promise<ItemDetail | null> {
    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'AuthFailed',
        'Domeggook API key is not configured (store_settings.domeggook_api_key).',
      );
    }

    const apiUrl =
      `${DOMEGGOOK_API}?ver=4.5&mode=getItemView` +
      `&aid=${encodeURIComponent(apiKey)}&no=${encodeURIComponent(productNo)}&om=json`;

    let res: Response;
    try {
      res = await fetch(apiUrl, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (e) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'Network',
        `Network error while calling getItemView (no=${productNo})`,
        e,
      );
    }

    if (!res.ok) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'BadResponse',
        `getItemView returned HTTP ${res.status}`,
      );
    }

    const raw = (await res.json()) as {
      domeggook?: Record<string, unknown>;
      errors?: unknown;
    };

    if (raw.errors || !raw.domeggook) {
      const errMsg = JSON.stringify(raw.errors ?? raw).slice(0, 200);
      // Domeggook returns 200 even on errors; treat as NotFound when product missing
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'BadResponse',
        `getItemView API error: ${errMsg}`,
      );
    }

    const item = raw.domeggook as {
      basis?: { title?: string; status?: string; minq?: number | string };
      price?: {
        supply?: unknown;
        dome?: unknown;
        resale?: { minimum?: number; Recommand?: number };
      };
      qty?: { inventory?: number; supplyUnit?: number };
      deli?: Record<string, unknown>;
      seller?: {
        id?: string;
        nick?: string;
        rank?: number;
        power?: string;
        score?: { avg?: number };
        company?: {
          name?: string;
          boss?: string;
          cno?: string;
          addr?: string;
          phone?: string;
        };
      };
      thumb?: { large?: string; largePng?: string; original?: string };
      selectOpt?: string;
      detail?: { country?: string; manufacturer?: string };
      category?: { current?: { name?: string; code?: string } };
      channel?: { supply?: boolean };
      desc?: { contents?: string };
    };

    const name = String(item.basis?.title ?? '').replace(/\s+/g, ' ').trim();
    const supplierPrice = parseSupplyPrice(item.price?.supply);
    const inventory = item.qty?.inventory ?? 0;
    const shipFee = parseShipFee(item.deli);
    const mergeShip = item.deli?.merge as { enable?: string } | undefined;
    const canMerge = mergeShip?.enable === 'y';
    // company.name is the real business name; nick is often empty string
    const sellerNick = String(
      item.seller?.company?.name || item.seller?.nick || '',
    );
    const sellerId = String(item.seller?.id ?? '');
    const sellerRank = item.seller?.rank ?? 0;
    // OPTION_FIELDNAME_FIX_2026-09-15 — 검증 완료(Vercel 런타임 로그로
    // 실제 raw selectOpt 확인: supPrice 필드가 정확히 존재하며 파싱값과
    // 일치함을 재확인). 진단 완료로 게이트 재적용, 평시엔 비활성.
    if (process.env.PROBE_SELECT_OPT === 'true') {
      console.log('[PROBE selectOpt raw]', item.selectOpt);
    }
    const options = parseOptions(item.selectOpt);
    // B-8: prefer thumb.original (highest source resolution, typically ≥760px).
    // largePng/large are auto-derived smaller crops (often _stt_330 variants).
    const thumbUrl =
      item.thumb?.original ?? item.thumb?.largePng ?? item.thumb?.large ?? '';
    // Domeggook serializes an empty detail body as an empty object {} rather
    // than '', so a nullish guard is insufficient. Coerce non-string to ''.
    const descContents =
      typeof item.desc?.contents === 'string' ? item.desc.contents : '';
    const galleryImages = extractGalleryImages(descContents);
    const images = dedupeImages([thumbUrl, ...galleryImages]);
    const country = item.detail?.country ?? '';
    const categoryName = item.category?.current?.name ?? '';
    const categoryCode = item.category?.current?.code ?? '';
    const isOnSupply = item.channel?.supply === true;
    const status = item.basis?.status ?? '';
    const minQuantity = parseMinq(item.basis?.minq);

    return {
      productNo,
      name,
      supplierPrice,
      images,
      options,
      description: stripHtmlToText(descContents),
      sourceUrl: `https://domeme.domeggook.com/s/${productNo}`,
      inventory,
      shipFee,
      canMerge,
      sellerNick,
      sellerId,
      sellerRank,
      categoryName,
      categoryCode,
      country,
      status,
      isOnSupply,
      minQuantity,
    };
  }

  /**
   * 6. Get the minimum order quantity via getItemView (single call).
   * Domeggook OpenAPI v4.5 returns basis.minq in the single-item shape.
   * Returns 1 when MOQ cannot be determined (treated as no restriction).
   */
  async getMinQuantity(productNo: string): Promise<number> {
    const detail = await this.getItemDetail(productNo);
    return detail?.minQuantity ?? 1;
  }

  /**
   * 2. Search items via getItemList ver 4.5.
   * Sprint 6-C: powers competitor tracker. Returns a page of search results.
   * Each result is a lightweight ItemSummary (no options / no description).
   *
   * Rate limit: 180/min, 15000/day (shared bucket with getItemView).
   * Caller throttles externally — adapter does no throttling.
   *
   * Filters mapped to native query params:
   *   keyword     → kw
   *   categoryCode → ca
   *   minPrice    → sp
   *   maxPrice    → ep
   *   sortBy      → so (recent=date, popular=hit, priceAsc=price_asc,
   *                     priceDesc=price_desc, sales=sale)
   *   page        → pg (1-based)
   *   pageSize    → sz (1..100; default 20)
   */
  async searchItems(filter: SearchFilter): Promise<ItemListResult> {
    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'AuthFailed',
        'Domeggook API key is not configured (store_settings.domeggook_api_key).',
      );
    }

    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));

    // ITEMLIST_FIX_2026-12-09 (measured live): getItemList exists only as
    // ver 4.1 — ver 4.5 answers "UNKNOWN_SERVICE", which this adapter turned
    // into an empty list, so keyword search (competitor tracking, substitute
    // finder) silently returned nothing. ver 4.1 also requires `market` and
    // its own sort codes (aa = price asc, ad = price desc verified; rd default)
    // and price range params mnp/mxp.
    const sortMap: Record<NonNullable<SearchFilter['sortBy']>, string> = {
      recent:    'da',
      popular:   'rd',
      priceAsc:  'aa',
      priceDesc: 'ad',
      sales:     'sd',
    };
    const so = filter.sortBy ? sortMap[filter.sortBy] : 'rd';

    const params = new URLSearchParams();
    params.set('ver', '4.1');
    params.set('market', 'supply'); // domeme (dropship channel) — the store sources here
    params.set('mode', 'getItemList');
    params.set('aid', apiKey);
    params.set('om', 'json');
    params.set('pg', String(page));
    params.set('sz', String(pageSize));
    params.set('so', so);
    if (filter.keyword)      params.set('kw', filter.keyword);
    if (filter.categoryCode) params.set('ca', filter.categoryCode);
    if (filter.minPrice != null) params.set('mnp', String(filter.minPrice));
    if (filter.maxPrice != null) params.set('mxp', String(filter.maxPrice));

    let res: Response;
    try {
      res = await fetch(`${DOMEGGOOK_API}?${params.toString()}`, { cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (e) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'Network',
        `Network error in searchItems (kw=${filter.keyword ?? ''})`,
        e,
      );
    }

    if (!res.ok) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'BadResponse',
        `searchItems returned HTTP ${res.status}`,
      );
    }

    const raw = (await res.json()) as {
      domeggook?: {
        header?: { numberOfItems?: number | string };
        list?: {
          item?: Array<{
            no?: string | number;
            title?: string;
            price?: number | string;
            seller?: { id?: string | number; nick?: string; company?: { name?: string } };
            // ver 4.1 list items carry the seller at the item root.
            id?: string | number;
            nick?: string;
            thumb?: string;
            url?: string;
            minq?: number | string;
          }>;
        };
      };
      errors?: unknown;
    };

    if (raw.errors || !raw.domeggook) {
      return { items: [], totalCount: 0, page, pageSize };
    }

    const dome = raw.domeggook;
    const rawItems = dome.list?.item ?? [];
    const totalCount = parseInt(String(dome.header?.numberOfItems ?? '0'), 10) || 0;

    const items: ItemSummary[] = rawItems.map((it) => {
      const productNo = String(it.no ?? '');
      const name = (it.title ?? '').replace(/\s+/g, ' ').trim();
      const priceRaw = it.price;
      const supplierPrice = typeof priceRaw === 'number'
        ? priceRaw
        : parseInt(String(priceRaw ?? '0'), 10) || 0;
      const sellerId = String(it.seller?.id ?? it.id ?? '');
      const sellerNick = String(it.seller?.company?.name || it.seller?.nick || it.nick || '');
      const thumbUrl = String(it.thumb ?? '');
      const sourceUrl = String(it.url ?? (productNo ? `https://domeme.domeggook.com/s/${productNo}` : ''));
      const minQuantity = parseMinq(it.minq);
      return {
        productNo,
        name,
        supplierPrice,
        thumbUrl,
        sellerId,
        sellerNick,
        sourceUrl,
        minQuantity,
      };
    });

    return { items, totalCount, page, pageSize };
  }

  /**
   * 3. Bulk inventory snapshot via getItemView multiple=true.
   * Domeggook OpenAPI v4.5 supports up to 100 productNos per call.
   * Caller must chunk inputs > 100 (caller responsibility, not adapter).
   * Returns same-length array; missing/error productNos get qty=-1, status='unknown'.
   * Rate limit: 180/min, 15000/day. Adapter does NOT throttle internally.
   */
  async getInventory(productNos: string[]): Promise<InventorySnapshot[]> {
    if (productNos.length === 0) return [];
    if (productNos.length > 100) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'BadResponse',
        `getInventory accepts max 100 productNos per call (got ${productNos.length}). Caller must chunk.`,
      );
    }

    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'AuthFailed',
        'Domeggook API key is not configured (store_settings.domeggook_api_key).',
      );
    }

    const polledAt = new Date();
    const idsParam = productNos.join(',');
    const apiUrl =
      `${DOMEGGOOK_API}?ver=4.5&mode=getItemView` +
      `&aid=${encodeURIComponent(apiKey)}&no=${encodeURIComponent(idsParam)}` +
      `&multiple=true&om=json`;

    let res: Response;
    try {
      res = await fetch(apiUrl, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS * 2) });
    } catch (e) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'Network',
        `Network error in getInventory (${productNos.length} ids)`,
        e,
      );
    }

    if (!res.ok) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'BadResponse',
        `getInventory returned HTTP ${res.status}`,
      );
    }

    // Real API shape (verified against live API 2026-07-18, work principle #270):
    //   multiple=true -> { domeggook: { item: [ { basis:{no,status}, qty:{inventory}, price:{supply} } ] } }
    //   single        -> { domeggook: {   basis:{no,status}, qty:{inventory}, price:{supply} } }
    // Note `inventory` arrives as a STRING ("7934"), and the item id lives at
    // basis.no — not at the item root, and there is no `multipleResult` wrapper.
    type DomeItem = {
      basis?: { no?: string | number; status?: string; minq?: number | string };
      qty?: { inventory?: number | string };
      price?: { supply?: number | string };
      // Verified live 2026-12-09: multiple=true items carry the full seller block.
      seller?: { id?: string | number; nick?: string; company?: { name?: string } };
    };
    const raw = (await res.json()) as {
      domeggook?: DomeItem & { item?: DomeItem[] };
      errors?: unknown;
    };

    if (raw.errors || !raw.domeggook) {
      // POISON_BATCH_2026-12-09 (measured live): ONE item that is no longer on
      // sale makes Domeggook reject the WHOLE multiple=true call with
      // "item is not on sale" and zero items — so 99 healthy products in
      // the same chunk used to read as qty=-1 and drift toward a false
      // "source gone". Bisect only on that specific rejection; any other global
      // error (auth, quota) keeps the old all-unknown behaviour so a real
      // outage does not explode into hundreds of calls.
      const errMsg = String((raw.errors as { dmessage?: string } | undefined)?.dmessage ?? '');
      const notOnSale = errMsg.includes(DOME_MSG_NOT_ON_SALE);
      if (notOnSale && productNos.length > 1) {
        const mid = Math.ceil(productNos.length / 2);
        // Halves run in parallel: depth is ~log2(100) = 7 round trips, and only
        // the branches that contain a rejected item keep splitting.
        const [left, right] = await Promise.all([
          this.getInventory(productNos.slice(0, mid)),
          this.getInventory(productNos.slice(mid)),
        ]);
        return [...left, ...right];
      }
      const singleStatus =
        productNos.length === 1
          ? notOnSale
            ? INV_STATUS_NOT_ON_SALE
            : errMsg.includes(DOME_MSG_NOT_FOUND) || errMsg.includes(DOME_MSG_BAD_NO)
              ? INV_STATUS_NOT_FOUND
              : 'unknown'
          : 'unknown';
      // N (2026-12-12): a global rejection of a multi-key call (auth, quota)
      // is a failed lookup, not news about the items — mark it 'error' with the
      // provider message so it neither raises alarms nor counts toward
      // source-gone, and the poller can show why.
      const globalFailure = productNos.length > 1;
      const reason = globalFailure ? `Domeggook rejected getInventory: ${errMsg.slice(0, 200) || 'no item data'}` : null;
      return productNos.map((no) => ({
        productNo: no,
        qty: -1,
        status: globalFailure ? INV_STATUS_ERROR : singleStatus,
        supplierPrice: null,
        error: reason,
        polledAt,
      }));
    }

    const dome = raw.domeggook;
    // multiple=true -> domeggook.item[]; single -> basis/qty at root.
    const items: DomeItem[] = dome.item ?? (dome.basis ? [dome] : []);

    // Build a map for O(1) lookup, then preserve input order
    const resultMap = new Map<string, InventorySnapshot>();
    for (const it of items) {
      // Item id lives at basis.no (not at the item root).
      const no = String(it.basis?.no ?? '');
      // inventory arrives as a string; coerce defensively and keep -1 as the
      // "could not read" sentinel (work principle #260).
      const invRaw = it.qty?.inventory;
      const invNum = invRaw === undefined || invRaw === null ? NaN : Number(invRaw);
      const qtyVal = Number.isFinite(invNum) ? invNum : -1;
      const statusVal = it.basis?.status ?? 'unknown';
      const supplyRaw = it.price?.supply;
      // parseSupplyPrice returns 0 when unavailable. Distinguish 0 (unknown) from
      // a real "free item" by treating only undefined as null.
      const supplierPrice =
        supplyRaw === undefined || supplyRaw === null ? null : parseSupplyPrice(supplyRaw);
      // Note: minq is parsed by the poller from a separate getItemDetail call when needed.
      // multiple=true response does not always include basis.minq for performance reasons.
      const sellerId = it.seller?.id != null ? String(it.seller.id).trim() : '';
      const sellerName = String(it.seller?.nick || it.seller?.company?.name || '').trim();
      if (no) {
        resultMap.set(no, {
          productNo: no,
          qty: qtyVal,
          status: String(statusVal),
          supplierPrice,
          sellerId: sellerId || null,
          sellerName: sellerName || null,
          polledAt,
        });
      }
    }

    return productNos.map(
      (no) =>
        resultMap.get(no) ?? {
          // A successful bulk response simply omits listings that no longer
          // exist (verified 2026-12-09 against single-item calls), so a missing
          // id here means "removed at the supplier", not "lookup failed".
          productNo: no,
          qty: -1,
          status: INV_STATUS_NOT_FOUND,
          supplierPrice: null,
          polledAt,
        },
    );
  }

  /**
   * 4. Category tree via getCat ver 2.0.
   * Sprint 6-E: powers the dome category cache. Returns the full domeggook
   * category tree (4-5 depth, thousands of nodes).
   *
   * Strategy: one root call returns the entire tree in a flat list. Each item
   * carries its own code, name, depth and parent code. We do not paginate.
   *
   * Rate limit: domeggook treats getCat as a low-cost call (single shot) but
   * we still respect the shared 180/min bucket. Adapter does not throttle —
   * caller (weekly cron) calls once per week so throttling is moot.
   */
  async getCategories(): Promise<Category[]> {
    const apiKey = await getApiKey();
    if (!apiKey) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'AuthFailed',
        'Domeggook API key is not configured (store_settings.domeggook_api_key).',
      );
    }

    const params = new URLSearchParams();
    params.set('ver', '2.0');
    params.set('mode', 'getCat');
    params.set('aid', apiKey);
    params.set('om', 'json');

    let res: Response;
    try {
      res = await fetch(`${DOMEGGOOK_API}?${params.toString()}`, { cache: 'no-store',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS * 2),
      });
    } catch (e) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'Network',
        'Network error in getCategories',
        e,
      );
    }

    if (!res.ok) {
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'BadResponse',
        `getCategories returned HTTP ${res.status}`,
      );
    }

    type RawNode = {
      code?: string | number;
      name?: string;
      depth?: number | string;
      parent?: string | number;
      parentCode?: string | number;
      itemCount?: number | string;
      cnt?: number | string;
    };

    const raw = (await res.json()) as {
      domeggook?: {
        list?: { category?: RawNode[] };
        category?: RawNode[];
      };
      errors?: unknown;
    };

    if (raw.errors || !raw.domeggook) return [];

    const rawList: RawNode[] =
      raw.domeggook.list?.category ?? raw.domeggook.category ?? [];

    return rawList
      .map((node) => {
        const code = String(node.code ?? '').trim();
        const name = (node.name ?? '').trim();
        const depthRaw = node.depth;
        const depth = typeof depthRaw === 'number'
          ? depthRaw
          : parseInt(String(depthRaw ?? '1'), 10) || 1;
        const parent = node.parent ?? node.parentCode;
        const parentCode = parent === undefined || parent === null || parent === ''
          ? null
          : String(parent);
        const cnt = node.itemCount ?? node.cnt ?? 0;
        const itemCount = typeof cnt === 'number'
          ? cnt
          : parseInt(String(cnt), 10) || 0;
        return code && name
          ? ({ code, name, depth, parentCode, itemCount } satisfies Category)
          : null;
      })
      .filter((c): c is Category => c !== null);
  }

  /**
   * 5. Order placement - requires Private API. Sprint 8 feature.
   */
  async placeOrder(_order: OrderRequest): Promise<OrderResult> {
    notImplemented(PLATFORM_CODE, 'placeOrder');
  }
}

// Singleton instance for convenience. Adapter is stateless so a single
// instance is safe across requests.
export const domemaeAdapter = new DomemaeAdapter();
