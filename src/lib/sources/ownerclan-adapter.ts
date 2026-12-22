// src/lib/sources/ownerclan-adapter.ts
// ============================================================================
// OwnerClanAdapter — real implementation (OWNERCLAN_INTEGRATION_2026-09-09)
// ============================================================================
//
// Source: OwnerClan (https://ownerclan.com), GraphQL-only API.
// Auth: username/password -> JWT (short-lived), re-issued automatically when
//       expired/about to expire. NOT the browser-cookie pattern used for
//       Domeggook/Domemae (supplier_sessions table) — OwnerClan requires a
//       password-backed token refresh, so credentials are read from
//       platforms.encrypted_password (AES-256-GCM, never plaintext) via
//       src/lib/security/credential-crypto.ts.
//
// Endpoints (operator-supplied official manual, 2026-09-09 — this project has
// NO other independent source for these URLs; treat the manual as sole
// source of truth and verify shape against real API responses rather than
// assuming fields beyond what's documented):
//   Auth (prod):  https://auth.ownerclan.com/auth       (POST, JSON body)
//   Auth (sbx):   https://auth-sandbox.ownerclan.com/auth
//   API  (prod):  https://api.ownerclan.com/v1/graphql  (GraphQL, Bearer JWT)
//   API  (sbx):   https://api-sandbox.ownerclan.com/v1/graphql
//
// Auth request body: { service: "ownerclan", userType: "seller", username, password }
// GraphQL reads use GET with `query` as a URL query param (per manual);
// writes (createOrder etc.) use POST. This adapter only implements reads
// (getItemDetail/getInventory/getMinQuantity) for Sprint 6 scope — order
// placement (placeOrder) remains NotImplemented until Sprint 8.
// ============================================================================

import { createHash } from 'crypto';
import { prisma } from '@/lib/prisma';
import { decryptCredential } from '@/lib/security/credential-crypto';
import {
  SourceAdapter,
  ItemDetail,
  SearchFilter,
  ItemListResult,
  InventorySnapshot,
  CrawledOption,
  Category,
  OrderRequest,
  OrderResult,
  SourceAdapterError,
  notImplemented,
  redactSecrets,
  describeSourceError,
  INV_STATUS_ERROR,
} from './source-adapter';

const PLATFORM_CODE = 'OWC';
const PLATFORM_NAME = 'OwnerClan';

const AUTH_URL = 'https://auth.ownerclan.com/auth';
const GRAPHQL_URL = 'https://api.ownerclan.com/v1/graphql';
const FETCH_TIMEOUT_MS = 15_000;
// 12-23: itemsByKeys for 6 keys measured at 31-47s (once >90s), from Vercel
// icn1 and from the Mac alike. The short default stays for interactive screens;
// the scheduled poll passes its own limit to getInventory.
// Every fetch here is 'no-store': Next 14 answered a repeated GET from its data
// cache (10ms), i.e. old stock.
/** N (2026-12-12): response body excerpt kept in error messages (no secrets). */
const BODY_EXCERPT = 200;

function excerpt(body: string, secret?: string): string {
  let t = body.replace(/\s+/g, ' ').trim();
  if (secret && secret.length >= 4) t = t.split(secret).join('[redacted]');
  return redactSecrets(t).slice(0, BODY_EXCERPT);
}

// In-memory JWT cache (per server instance). OwnerClan JWT TTL is not
// documented in the manual, so we conservatively re-auth every 50 minutes
// rather than trusting an unverified long cache (#231 — don't assume
// undocumented behavior).
const TOKEN_TTL_MS = 50 * 60 * 1000;
let cachedToken: { token: string; issuedAt: number } | null = null;

// ----------------------------------------------------------------------------
// U+ (2026-12-12): app-wide OwnerClan call discipline (per server instance).
// Prod evidence: a 401 "token expired" came back, the re-issued token had the
// SAME fingerprint and was rejected again, while a single doctor call at the
// same time could succeed -> OwnerClan throttles bursts and reports it as an
// expired token. So every HTTP call to OwnerClan (auth included) goes through
// one queue: at most 1 in flight, starts >= OWC_MIN_GAP_MS apart, and no start
// before `throttledUntil` (set by the 401 backoff below).
// ----------------------------------------------------------------------------
const OWC_MIN_GAP_MS = 1_500;
const OWC_BACKOFF_MS = [5_000, 15_000];
/** Calls ending in a 401/throttle within this window... */
const OWC_DEFER_WINDOW_MS = 5 * 60 * 1000;
/** ...this many times defer every further call until the window clears. */
const OWC_DEFER_AFTER = 3;

let owcTail: Promise<unknown> = Promise.resolve();
let owcLastStart = 0;
let owcThrottledUntil = 0;
const owcAuthFailures: number[] = [];

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Run one OwnerClan HTTP call in the global queue. Never nest (auth is its own slot). */
function owcSlot<T>(fn: () => Promise<T>): Promise<T> {
  const run = owcTail.then(async () => {
    const startAt = Math.max(owcLastStart + OWC_MIN_GAP_MS, owcThrottledUntil);
    const wait = startAt - Date.now();
    if (wait > 0) await sleep(wait);
    owcLastStart = Date.now();
    return fn();
  });
  owcTail = run.catch(() => undefined);
  return run;
}

function recentOwcAuthFailures(): number {
  const cutoff = Date.now() - OWC_DEFER_WINDOW_MS;
  while (owcAuthFailures.length > 0 && owcAuthFailures[0] < cutoff) owcAuthFailures.shift();
  return owcAuthFailures.length;
}

/**
 * Fetch OwnerClan credentials from platforms table (encrypted at rest).
 * Returns null if not configured yet (operator hasn't entered ID/PW).
 */
async function getCredentials(): Promise<{ username: string; password: string } | null> {
  const platform = await prisma.platform.findUnique({
    where: { code: PLATFORM_CODE },
    select: { loginUsername: true, encryptedPassword: true },
  });
  if (!platform?.loginUsername || !platform.encryptedPassword) return null;
  try {
    const password = decryptCredential(platform.encryptedPassword);
    return { username: platform.loginUsername, password };
  } catch (e) {
    throw new SourceAdapterError(
      PLATFORM_CODE,
      'AuthFailed',
      'Failed to decrypt stored OwnerClan credentials (encryption key mismatch or corrupted data).',
      e,
    );
  }
}

/**
 * Issue a fresh JWT from OwnerClan's auth endpoint. Never logs the password.
 */
async function issueToken(username: string, password: string): Promise<string> {
  let res: Response;
  try {
    res = await owcSlot(() => fetch(AUTH_URL, {
      cache: 'no-store', method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service: 'ownerclan', userType: 'seller', username, password }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    }));
  } catch (e) {
    throw new SourceAdapterError(PLATFORM_CODE, 'Network', `Network error contacting OwnerClan auth endpoint (${describeSourceError(e, 160)}).`, e);
  }

  if (!res.ok) {
    // Surface the raw response body for diagnosis — OwnerClan's manual does
    // not document error response shape, and a generic "401" alone doesn't
    // tell us whether it's wrong credentials vs. a missing required field vs.
    // an IP/account-not-provisioned block (#231 — don't guess, show the
    // actual server message).
    const bodyText = await res.text().catch(() => '');
    const kind = res.status === 401 || res.status === 403 ? 'AuthFailed' : res.status === 429 ? 'RateLimited' : 'BadResponse';
    throw new SourceAdapterError(
      PLATFORM_CODE,
      kind,
      `OwnerClan auth returned HTTP ${res.status}. Body: ${excerpt(bodyText, password)}`,
    );
  }

  // Manual does not specify the exact response shape; the token is returned
  // as raw text per the documented flow (JWT strings are not valid JSON).
  // We accept either a bare JWT string or a { token } JSON wrapper, and fail
  // loudly (not silently) if neither shape matches — no guessing (#231).
  const raw = await res.text();
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { token?: string; accessToken?: string };
      const token = parsed.token ?? parsed.accessToken;
      if (token) return token;
    } catch {
      // fall through to error below
    }
  } else if (trimmed.length > 20 && trimmed.split('.').length === 3) {
    // looks like a raw JWT (header.payload.signature)
    return trimmed;
  }
  throw new SourceAdapterError(
    PLATFORM_CODE,
    'BadResponse',
    `OwnerClan auth response did not match expected shape (JWT string or {token}). Raw length: ${trimmed.length}.`,
  );
}

/** Get a valid JWT, reusing the cache when still fresh. */
async function getToken(): Promise<string> {
  if (cachedToken && Date.now() - cachedToken.issuedAt < TOKEN_TTL_MS) {
    return cachedToken.token;
  }
  const creds = await getCredentials();
  if (!creds) {
    throw new SourceAdapterError(
      PLATFORM_CODE,
      'AuthFailed',
      'OwnerClan credentials are not configured (platforms.login_username / encrypted_password).',
    );
  }
  const token = await issueToken(creds.username, creds.password);
  cachedToken = { token, issuedAt: Date.now() };
  return token;
}

/** N3 (2026-12-12): short, non-reversible token fingerprint for diagnostics (sha256, 8 hex). */
function tokenFp(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 8);
}

/** N3: top-level field of a query ("allItems", "itemsByKeys", ...) for error tags. */
function opName(query: string): string {
  return /\{\s*([A-Za-z_]\w*)/.exec(query)?.[1] ?? 'unknown';
}

export interface GraphQLCallOptions {
  /** Per-request timeout. allItems keyword search was measured at 10-45s (12-12). */
  timeoutMs?: number;
}

/**
 * Execute a GraphQL query against OwnerClan's single endpoint using GET
 * (per manual: reads use GET with `query` as a URL param). Auto-retries once
 * with a forced re-auth if the first attempt gets a 401 (token expired
 * earlier than our TTL estimate).
 *
 * N3 (2026-12-12): every thrown error carries a diagnostic tag
 * "[op=.. url=.. a1=<http>/<ms>/tok=<fp>(cached|fresh) a2=..]" so a failure
 * in prod tells which query, how long the URL was, how long each attempt took,
 * whether the 401 retry ran and whether it used a different token. Only a
 * sha256 prefix of the token is ever included.
 */
async function fetchGraphQL<T>(query: string, variables?: Record<string, unknown>, opts: GraphQLCallOptions = {}): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
  const url = new URL(GRAPHQL_URL);
  url.searchParams.set('query', query);
  if (variables) url.searchParams.set('variables', JSON.stringify(variables));
  const href = url.toString();
  const attempts: string[] = [];
  const tag = () => `[op=${opName(query)} url=${href.length} ${attempts.join(' ')}]`;

  const run = async (token: string, source: 'cached' | 'fresh'): Promise<Response> => {
    const label = `a${attempts.length + 1}`;
    const t0 = Date.now();
    try {
      const r = await owcSlot(() => fetch(href, {
        cache: 'no-store', method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(timeoutMs),
      }));
      attempts.push(`${label}=${r.status}/${Date.now() - t0}ms/tok=${tokenFp(token)}(${source})`);
      return r;
    } catch (e) {
      attempts.push(`${label}=ERR/${Date.now() - t0}ms/tok=${tokenFp(token)}(${source})`);
      throw new SourceAdapterError(
        PLATFORM_CODE,
        'Network',
        `Network error contacting OwnerClan GraphQL ${tag()} timeout ${timeoutMs}ms (${describeSourceError(e, 120)})`,
        e,
      );
    }
  };

  // U+: after OWC_DEFER_AFTER throttled calls in the window, fail fast so the
  // rest of this run (poll / option sync) does not burn time on certain 401s.
  if (recentOwcAuthFailures() >= OWC_DEFER_AFTER) {
    throw new SourceAdapterError(
      PLATFORM_CODE,
      'RateLimited',
      `owc-deferred: ${OWC_DEFER_AFTER}+ throttled calls in the last ${OWC_DEFER_WINDOW_MS / 60000} min, retried next run [op=${opName(query)}]`,
    );
  }

  const wasCached = !!cachedToken && Date.now() - cachedToken.issuedAt < TOKEN_TTL_MS;
  let token = await getToken();
  let res = await run(token, wasCached ? 'cached' : 'fresh');

  if (res.status === 401) {
    // Token expired sooner than expected — force re-auth once.
    const firstBody = await res.text().catch(() => '');
    attempts[attempts.length - 1] += `:"${excerpt(firstBody).slice(0, 40)}"`;
    const firstFp = tokenFp(token);
    cachedToken = null;
    token = await getToken();
    const sameToken = tokenFp(token) === firstFp;
    res = await run(token, 'fresh');

    // U+: re-issue returned the same token and it is still refused -> this is
    // throttling, not expiry. Back off (the queue holds every OwnerClan call
    // until then) and retry; give up as 'owc-throttled' after the last step.
    if (res.status === 401 && sameToken) {
      for (const wait of OWC_BACKOFF_MS) {
        await res.text().catch(() => '');
        owcThrottledUntil = Math.max(owcThrottledUntil, Date.now() + wait);
        res = await run(token, 'cached');
        if (res.status !== 401) break;
      }
      if (res.status === 401) {
        owcAuthFailures.push(Date.now());
        throw new SourceAdapterError(
          PLATFORM_CODE,
          'RateLimited',
          `owc-throttled: 401 with the same token after re-issue and ${OWC_BACKOFF_MS.map((m) => m / 1000).join('s/')}s backoff ${tag()}`,
        );
      }
    }
    if (res.status === 401) owcAuthFailures.push(Date.now());
  }

  if (!res.ok) {
    // N: the status alone hid the cause (IP block vs. throttling vs. outage).
    const bodyText = await res.text().catch(() => '');
    const kind = res.status === 429 ? 'RateLimited' : res.status === 403 ? 'AuthFailed' : 'BadResponse';
    throw new SourceAdapterError(PLATFORM_CODE, kind, `OwnerClan GraphQL returned HTTP ${res.status} ${tag()} Body: ${excerpt(bodyText)}`);
  }

  const rawBody = await res.text();
  let json: { data?: T; errors?: Array<{ message: string }> };
  try {
    json = JSON.parse(rawBody) as { data?: T; errors?: Array<{ message: string }> };
  } catch (e) {
    throw new SourceAdapterError(PLATFORM_CODE, 'BadResponse', `OwnerClan GraphQL returned non-JSON ${tag()} Body: ${excerpt(rawBody)}`, e);
  }
  if (json.errors && json.errors.length > 0) {
    throw new SourceAdapterError(
      PLATFORM_CODE,
      'BadResponse',
      `OwnerClan GraphQL errors ${tag()}: ${json.errors.map((e) => e.message).join('; ')}`,
    );
  }
  if (json.data === undefined) {
    throw new SourceAdapterError(PLATFORM_CODE, 'BadResponse', `OwnerClan GraphQL response missing data field. ${tag()}`);
  }
  return json.data;
}

// ----------------------------------------------------------------------------
// GraphQL query field names below come directly from the operator-supplied
// manual (item / itemsByKeys / allItems / itemHistories / createOrder /
// simulateCreateOrder / order / allOrders). We deliberately request the
// narrowest field set needed for each adapter method rather than guessing at
// a wide shape — GraphQL lets us discover exact field names via the
// OwnerClan Playground (browser at GRAPHQL_URL) if a query below turns out
// to reference a wrong field; that will surface as a clear GraphQL error
// from fetchGraphQL rather than a silent wrong value.
// ----------------------------------------------------------------------------

interface OwnerClanItemOption {
  price?: number;
  quantity?: number;
  optionAttributes?: Array<{ name?: string | null; value?: string | null } | null>;
}

// H (2026-12-10) — verified live (item WFOGZEH): Item has no vendor field,
// but metadata.vendorKey is the supplier's stable id and `production` carries
// the supplier's business name (matched the existing supplier "씨엔에스글로벌").
interface OwnerClanMetadata {
  vendorKey?: number | string | null;
}

/** Namespaced seller id stored in Supplier.domeggookSellerId (the shared seller-id column). */
export const OWC_SELLER_PREFIX = 'owc:';
const OWC_FALLBACK_SELLER = 'owc:ownerclan';
const OWC_FALLBACK_NAME = '\uC624\uB108\uD074\uB79C'; // 오너클랜
function owcSellerId(meta: OwnerClanMetadata | null | undefined): string | null {
  const k = meta?.vendorKey;
  return k === null || k === undefined || String(k).trim() === '' ? null : `${OWC_SELLER_PREFIX}${String(k).trim()}`;
}

// `production` is a free-text manufacturer field: often the vendor's business
// name, but measured values also include "상세설명참조" / "상세참조" (see detail
// page). Those are not names — return null so callers fall back to the key.
const NOT_A_NAME = /(상세|참조|참고)/;
function vendorName(production: string | null | undefined): string | null {
  const v = (production ?? '').trim();
  return v && !NOT_A_NAME.test(v) ? v : null;
}

function optionLabel(o: OwnerClanItemOption): string {
  const attrs = (o.optionAttributes ?? []).filter((a): a is { name?: string | null; value?: string | null } => !!a);
  return attrs.map((a) => (a.value ?? '').trim()).filter(Boolean).join(' / ');
}

/** Per-option stock rows (G) with names; addPrice is relative to the item price. */
function mapOptions(it: OwnerClanItem): CrawledOption[] {
  return (it.options ?? []).map((o) => ({
    name: optionLabel(o),
    qty: o.quantity ?? 0,
    addPrice: typeof o.price === 'number' && typeof it.price === 'number' ? Math.max(0, Math.round(o.price - it.price)) : 0,
  }));
}

const PRODUCT_URL = (key: string) => `https://www.ownerclan.com/V2/product/view.php?selfcode=${encodeURIComponent(key)}`;
// Z (2026-12-12): 20, not 50 — the finder confirms its top 8 by similarity, and
// a smaller page answers faster on OwnerClan's slow allItems.
const SEARCH_MAX_PAGE_SIZE = 20;
/**
 * Z: identical keyword searches within 24h reuse the first answer (per server
 * instance — Fluid Compute reuses instances, a cold start simply misses).
 * Re-opening the substitute finder for the same listing then costs 0 calls.
 */
const SEARCH_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const SEARCH_CACHE_MAX = 200;
const searchCache = new Map<string, { at: number; result: ItemListResult }>();
/**
 * N3 (2026-12-12, measured locally against prod API): allItems keyword search
 * took 10-31s over GET (and one POST took >45s), so the default 15s fetch
 * timeout cut most searches. 30s still fits inside the substitute finder's
 * 35s OwnerClan budget. GET is kept: POST was accepted but not reliably faster.
 */
const SEARCH_TIMEOUT_MS = 30_000;
/** allItems keyword search query (shared with the doctor's &search= probe). */
const ALL_ITEMS_SEARCH_QUERY = `query($s: String, $n: Int, $min: Int, $max: Int) { allItems(first: $n, search: $s, status: available, minPrice: $min, maxPrice: $max) { edges { node { key name price production metadata images(size: small) } } } }`;

interface OwnerClanItem {
  key: string;
  name?: string;
  price?: number;
  shippingFee?: number;
  origin?: string;
  // FIELD_NAME_CORRECTION_2026-09-09 — verified against the operator-supplied
  // Seller Manual (v0.11.0) Method > item section: OwnerClan's Item type has
  // NO top-level stock/inventory field. Inventory lives per-SKU under
  // options[].quantity (every item has at least one options entry, even
  // items with no real option choices — that's the SKU row). status is the
  // documented sale-state enum: "available" | "soldout" | "unavailable" |
  // "discontinued". A prior version of this adapter guessed a nonexistent
  // `stock` field, which GraphQL silently returned as null (no error,
  // because GraphQL just omits unknown-but-nullable-looking fields in some
  // configurations) — this produced qty:-1 for every real product with no
  // visible failure. Fixed by summing options[].quantity instead.
  status?: string;
  options?: OwnerClanItemOption[];
  production?: string | null;
  metadata?: OwnerClanMetadata | null;
  images?: string[] | null;
}

// STATUS_VOCAB_2026-12-09 — every consumer (alerts, badges, disposition)
// compares against the Domeggook vocabulary ('판매중' = on sale). OwnerClan
// returned its own enum, so a healthy 'available' item read as "not on sale"
// everywhere. Map to the shared vocabulary at the adapter boundary.
const OWC_STATUS_MAP: Record<string, string> = {
  available: '\uD310\uB9E4\uC911',      // on sale
  soldout: '\uD488\uC808',               // sold out
  unavailable: 'not_on_sale',
  discontinued: 'not_found',
};
function normalizeOwcStatus(raw: string | undefined): string {
  if (!raw) return 'unknown';
  return OWC_STATUS_MAP[raw] ?? raw;
}

/**
 * OwnerClan's Item has no single stock field — inventory lives per-SKU
 * under options[].quantity (see FIELD_NAME_CORRECTION_2026-09-09 above).
 * -1 (unknown, matches the rest of this codebase's -1 = unknown convention)
 * when no options data came back at all; otherwise the sum across every SKU.
 */
function sumOptionQuantities(options: OwnerClanItemOption[] | undefined): number {
  if (!options || options.length === 0) return -1;
  let sum = 0;
  for (const o of options) sum += o.quantity ?? 0;
  return sum;
}

export class OwnerClanAdapter implements SourceAdapter {
  readonly platformCode = PLATFORM_CODE;
  readonly platformName = PLATFORM_NAME;

  async getItemDetail(productNo: string): Promise<ItemDetail | null> {
    const query = `query($key: ID!) { item(key: $key) { key name price shippingFee origin status production metadata images(size: large) options { price quantity optionAttributes { name value } } } }`;
    let data: { item: OwnerClanItem | null };
    try {
      // P (12-12): interactive single lookup (꿀통 담기 / substitute apply) —
      // same 30s ceiling as search; 15s was measured to time out at busy hours.
      data = await fetchGraphQL<{ item: OwnerClanItem | null }>(query, { key: productNo }, { timeoutMs: SEARCH_TIMEOUT_MS });
    } catch (e) {
      if (e instanceof SourceAdapterError && e.kind === 'NotFound') return null;
      throw e;
    }
    if (!data.item) return null;
    const it = data.item;
    const totalQty = sumOptionQuantities(it.options);
    return {
      productNo: it.key,
      name: it.name ?? '',
      supplierPrice: it.price ?? 0,
      images: Array.isArray(it.images) ? it.images.filter(Boolean) : [],
      // Per-option stock (G) with names from optionAttributes. Additional
      // price is relative to the item price.
      options: mapOptions(it),
      description: '',
      sourceUrl: PRODUCT_URL(it.key),
      inventory: totalQty,
      shipFee: it.shippingFee ?? 0,
      canMerge: false,
      sellerNick: vendorName(it.production) ?? '',
      sellerId: owcSellerId(it.metadata) ?? '',
      sellerRank: 0,
      categoryName: '',
      categoryCode: '',
      country: it.origin ?? '',
      // Shared vocabulary ('판매중' = on sale) — the substitute apply flow and
      // badges compare against it (was the raw enum before 2026-12-10).
      status: normalizeOwcStatus(it.status),
      isOnSupply: false,
      minQuantity: 1,
    };
  }

  /**
   * H (2026-12-10): keyword search via allItems(search:, status: available) —
   * verified live (edges.node). Cursor paging: only page 1 is supported, which
   * is all the substitute finder asks for. Read-only.
   */
  async searchItems(filter: SearchFilter): Promise<ItemListResult> {
    const pageSize = Math.min(SEARCH_MAX_PAGE_SIZE, Math.max(1, filter.pageSize ?? 20));
    const page = filter.page ?? 1;
    if (page > 1) return { items: [], totalCount: 0, page, pageSize };
    const vars = { s: filter.keyword ?? '', n: pageSize, min: filter.minPrice ?? null, max: filter.maxPrice ?? null };
    const cacheKey = JSON.stringify(vars);
    const hit = searchCache.get(cacheKey);
    if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL_MS) return hit.result;
    const data = await fetchGraphQL<{ allItems: { edges: Array<{ node: OwnerClanItem | null } | null> } | null }>(
      ALL_ITEMS_SEARCH_QUERY,
      vars,
      { timeoutMs: SEARCH_TIMEOUT_MS },
    );
    const nodes = (data.allItems?.edges ?? []).map((e) => e?.node).filter((n): n is OwnerClanItem => !!n && !!n.key);
    const result: ItemListResult = {
      items: nodes.map((n) => ({
        productNo: n.key,
        name: n.name ?? '',
        supplierPrice: typeof n.price === 'number' ? Math.round(n.price) : 0,
        thumbUrl: Array.isArray(n.images) && n.images[0] ? n.images[0] : '',
        sellerId: owcSellerId(n.metadata) ?? '',
        sellerNick: vendorName(n.production) ?? '',
        sourceUrl: PRODUCT_URL(n.key),
        minQuantity: 1,
      })),
      totalCount: nodes.length,
      page,
      pageSize,
    };
    if (searchCache.size >= SEARCH_CACHE_MAX) searchCache.delete(searchCache.keys().next().value as string);
    searchCache.set(cacheKey, { at: Date.now(), result });
    return result;
  }

  /**
   * Bulk inventory via itemsByKeys (documented: up to 5000 keys/call).
   * Returns qty=-1/status='unknown' for any key OwnerClan doesn't return
   * (never silently drops — caller expects same-length coverage, #260).
   */
  async getInventory(productNos: string[], opts: GraphQLCallOptions = {}): Promise<InventorySnapshot[]> {
    if (productNos.length === 0) return [];
    // Z: optionAttributes (names) ride along, so the same call also gives the
    // option-stock badge its data (the daily getItemDetail per item is skipped).
    const query = `query($keys: [ID!]!) { itemsByKeys(keys: $keys) { key price status production metadata options { price quantity optionAttributes { name value } } } }`;
    const polledAt = new Date();
    // N (2026-12-12): authenticate first. An auth/network failure here fails
    // every key the same way, so it is thrown to the caller (the poller then
    // records status 'error' + the reason) instead of being retried per key
    // and flattened into a silent 'unknown' (prod 12-11: 6/6 unknown, no log).
    await getToken();
    let data: { itemsByKeys: OwnerClanItem[] };
    try {
      data = await fetchGraphQL<{ itemsByKeys: OwnerClanItem[] }>(query, { keys: productNos }, opts);
    } catch (err) {
      // POISON_BATCH_2026-12-09 (same root cause as the Domeggook adapter):
      // one bad key made the whole itemsByKeys call fail, so every product in
      // the batch read as an error (3 OwnerClan listings on 12-09 21:00). Fall
      // back to one call per key so a single bad key only affects itself.
      if (productNos.length === 1) throw err;
      // Throttled or auth lost mid-run: retrying each key would only repeat it.
      // Z (2026-12-12): same for a network error / timeout — that is OwnerClan
      // being slow, not one poisoned key, and N sequential single calls (up to
      // 15s each) only add load past the poller's 20s OwnerClan budget. Only a
      // BadResponse (GraphQL error = the poison-key case) fans out per key.
      if (err instanceof SourceAdapterError && (err.kind === 'AuthFailed' || err.kind === 'RateLimited' || err.kind === 'Network')) throw err;
      // Sequential on purpose: parallel single calls were measured to fail
      // (one of three returned nothing), most likely provider throttling.
      const parts: InventorySnapshot[] = [];
      for (const no of productNos) {
        try {
          parts.push((await this.getInventory([no], opts))[0]);
        } catch (e) {
          // N: 'error' (lookup failed) is not 'unknown' (not returned) — keep the reason.
          parts.push({ productNo: no, qty: -1, status: INV_STATUS_ERROR, supplierPrice: null, error: describeSourceError(e), polledAt });
        }
      }
      return parts;
    }
    // N (2026-12-12, measured locally): the same single-key itemsByKeys call
    // returned the item once (45s) and an empty list once (6s), with HTTP 200
    // and no errors. An empty list is therefore not proof the items are gone:
    // retry once, and if a multi-key batch is still empty mark it as a failed
    // lookup ('error') instead of N silent unknowns. A single key that stays
    // empty keeps 'unknown' so a really delisted item still reaches source-gone.
    if ((data.itemsByKeys ?? []).length === 0) {
      try {
        data = await fetchGraphQL<{ itemsByKeys: OwnerClanItem[] }>(query, { keys: productNos }, opts);
      } catch (e) {
        // Keep why the second try failed; an empty list alone says nothing.
        const why = describeSourceError(e);
        return productNos.map((no) => ({ productNo: no, qty: -1, status: INV_STATUS_ERROR, supplierPrice: null, error: why, polledAt }));
      }
      if ((data.itemsByKeys ?? []).length === 0 && productNos.length > 1) {
        const reason = `BadResponse: OwnerClan itemsByKeys returned an empty list for ${productNos.length} keys (twice)`;
        return productNos.map((no) => ({ productNo: no, qty: -1, status: INV_STATUS_ERROR, supplierPrice: null, error: reason, polledAt }));
      }
    }
    const byKey = new Map((data.itemsByKeys ?? []).map((it) => [it.key, it]));
    return productNos.map((no) => {
      const it = byKey.get(no);
      return {
        productNo: no,
        qty: it ? sumOptionQuantities(it.options) : -1,
        status: normalizeOwcStatus(it?.status),
        supplierPrice: it?.price ?? null,
        // H: lets the poller's supplier auto-assign attach the real vendor.
        // No vendorKey on a found item -> the single "OwnerClan" supplier (spec §H-3).
        sellerId: it ? (owcSellerId(it.metadata) ?? OWC_FALLBACK_SELLER) : null,
        sellerName: it ? (owcSellerId(it.metadata) ? vendorName(it.production) : OWC_FALLBACK_NAME) : null,
        options: it && Array.isArray(it.options) ? mapOptions(it) : null,
        polledAt,
      };
    });
  }

  async getCategories(): Promise<Category[]> {
    console.log(`[${PLATFORM_CODE}] getCategories stub called`);
    notImplemented(PLATFORM_CODE, 'getCategories');
  }

  async placeOrder(order: OrderRequest): Promise<OrderResult> {
    console.log(`[${PLATFORM_CODE}] placeOrder stub called:`, order);
    notImplemented(PLATFORM_CODE, 'placeOrder');
  }

  async getMinQuantity(productNo: string): Promise<number> {
    const detail = await this.getItemDetail(productNo);
    return detail?.minQuantity ?? 1;
  }
}

// ----------------------------------------------------------------------------
// N (2026-12-12): read-only diagnosis for /api/debug/ownerclan-doctor.
// Prod (Vercel icn1) read every OwnerClan key as unknown while the same code
// and DB credentials worked on the operator's Mac. Each step reports what it
// saw (HTTP status, body excerpt, timing) so the cause can be told apart:
// IP allowlist, auth latency/timeout, or a CREDENTIAL_ENCRYPTION_KEY mismatch.
// Never returns the password, the token, or the encryption key.
// ----------------------------------------------------------------------------
export interface OwnerClanDiagnosis {
  credentials: { configured: boolean; usernameHint: string | null; decrypt: 'ok' | 'failed' | 'skipped'; error?: string };
  auth: { attempted: boolean; httpStatus: number | null; ms: number | null; tokenShapeOk: boolean; tokenLength: number | null; bodyExcerpt?: string; error?: string };
  query: { attempted: boolean; sampleKey: string | null; httpStatus: number | null; ms: number | null; item?: { key: string; status: string; qty: number } | null; bodyExcerpt?: string; error?: string };
  /**
   * N3: allItems keyword search, run twice: `direct` with the token this
   * diagnosis just issued (raw HTTP), `adapter` through searchItems (cached
   * token + 401 retry, exactly the substitute-finder path).
   */
  search?: {
    keyword: string;
    direct: { httpStatus: number | null; ms: number | null; urlLength: number; edges: number | null; tokenFp: string | null; bodyExcerpt?: string; error?: string };
    adapter: { ms: number; count: number | null; error?: string };
  };
}

export async function diagnoseOwnerClan(sampleKey: string | null, searchKeyword: string | null = null): Promise<OwnerClanDiagnosis> {
  const out: OwnerClanDiagnosis = {
    credentials: { configured: false, usernameHint: null, decrypt: 'skipped' },
    auth: { attempted: false, httpStatus: null, ms: null, tokenShapeOk: false, tokenLength: null },
    query: { attempted: false, sampleKey, httpStatus: null, ms: null },
  };

  const platform = await prisma.platform.findUnique({
    where: { code: PLATFORM_CODE },
    select: { loginUsername: true, encryptedPassword: true },
  });
  out.credentials.configured = !!platform?.loginUsername && !!platform?.encryptedPassword;
  if (platform?.loginUsername) {
    const u = platform.loginUsername;
    out.credentials.usernameHint = `${u.slice(0, 2)}*** (len ${u.length})`;
  }
  if (!out.credentials.configured) return out;

  let password: string;
  try {
    password = decryptCredential(platform!.encryptedPassword!);
    out.credentials.decrypt = 'ok';
  } catch (e) {
    out.credentials.decrypt = 'failed';
    out.credentials.error = describeSourceError(e, 200);
    return out;
  }

  out.auth.attempted = true;
  let token: string | null = null;
  const t0 = Date.now();
  try {
    const res = await fetch(AUTH_URL, {
      cache: 'no-store', method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service: 'ownerclan', userType: 'seller', username: platform!.loginUsername, password }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    out.auth.httpStatus = res.status;
    const body = (await res.text()).trim();
    out.auth.ms = Date.now() - t0;
    if (res.ok) {
      let candidate = body;
      if (body.startsWith('{')) {
        try {
          const parsed = JSON.parse(body) as { token?: string; accessToken?: string };
          candidate = parsed.token ?? parsed.accessToken ?? '';
        } catch { candidate = ''; }
      }
      out.auth.tokenShapeOk = candidate.length > 20 && candidate.split('.').length === 3;
      out.auth.tokenLength = candidate.length || null;
      if (out.auth.tokenShapeOk) token = candidate;
      else out.auth.bodyExcerpt = excerpt(body, password);
    } else {
      out.auth.bodyExcerpt = excerpt(body, password);
    }
  } catch (e) {
    out.auth.ms = Date.now() - t0;
    out.auth.error = describeSourceError(e, 200);
  }
  if (token && searchKeyword) out.search = await diagnoseSearch(token, searchKeyword);
  if (!token || !sampleKey) return out;

  out.query.attempted = true;
  const q = `query($keys: [ID!]!) { itemsByKeys(keys: $keys) { key status options { quantity } } }`;
  const url = new URL(GRAPHQL_URL);
  url.searchParams.set('query', q);
  url.searchParams.set('variables', JSON.stringify({ keys: [sampleKey] }));
  const t1 = Date.now();
  try {
    const res = await fetch(url.toString(), {
      cache: 'no-store', method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    out.query.httpStatus = res.status;
    const body = await res.text();
    out.query.ms = Date.now() - t1;
    try {
      const json = JSON.parse(body) as { data?: { itemsByKeys?: OwnerClanItem[] }; errors?: Array<{ message: string }> };
      if (json.errors?.length) out.query.error = redactSecrets(json.errors.map((x) => x.message).join('; ')).slice(0, 200);
      const it = json.data?.itemsByKeys?.[0];
      out.query.item = it ? { key: it.key, status: normalizeOwcStatus(it.status), qty: sumOptionQuantities(it.options) } : null;
      if (!it && res.ok && !out.query.error) out.query.error = 'HTTP 200 but itemsByKeys was empty (OwnerClan was measured to do this intermittently)';
      if (!res.ok) out.query.bodyExcerpt = excerpt(body);
    } catch {
      out.query.bodyExcerpt = excerpt(body);
    }
  } catch (e) {
    out.query.ms = Date.now() - t1;
    out.query.error = describeSourceError(e, 200);
  }
  return out;
}

/**
 * 12-22: per-step timing of the read paths the crons use, with no retry, no
 * queue and no short budget, so prod can be compared with the Mac. Read-only.
 */
export interface OwnerClanProbeStep { step: string; httpStatus: number | null; ms: number; items: number | null; error?: string }

export async function probeOwnerClan(keys: string[], timeoutMs = 60_000): Promise<OwnerClanProbeStep[]> {
  const steps: OwnerClanProbeStep[] = [];
  let t0 = Date.now();
  let token: string;
  try {
    token = await getToken();
    steps.push({ step: 'auth', httpStatus: 200, ms: Date.now() - t0, items: null });
  } catch (e) {
    steps.push({ step: 'auth', httpStatus: null, ms: Date.now() - t0, items: null, error: describeSourceError(e, 300) });
    return steps;
  }
  const bulk = 'query($keys: [ID!]!) { itemsByKeys(keys: $keys) { key price status production metadata options { price quantity optionAttributes { name value } } } }';
  const one = 'query($key: ID!) { item(key: $key) { key status } }';
  const calls: Array<[string, string, Record<string, unknown>]> = [
    [`itemsByKeys x${keys.length}`, bulk, { keys }],
    ['itemsByKeys x1', bulk, { keys: keys.slice(0, 1) }],
    ['item x1 (key status only)', one, { key: keys[0] }],
  ];
  for (const [step, query, variables] of calls) {
    await sleep(OWC_MIN_GAP_MS);
    const url = new URL(GRAPHQL_URL);
    url.searchParams.set('query', query);
    url.searchParams.set('variables', JSON.stringify(variables));
    t0 = Date.now();
    const out: OwnerClanProbeStep = { step, httpStatus: null, ms: 0, items: null };
    try {
      const res = await fetch(url.toString(), { cache: 'no-store', method: 'GET', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeoutMs) });
      out.httpStatus = res.status;
      const body = await res.text();
      if (!res.ok) out.error = excerpt(body);
      else {
        const json = JSON.parse(body) as { data?: { itemsByKeys?: unknown[]; item?: unknown }; errors?: Array<{ message: string }> };
        out.items = json.data?.itemsByKeys?.length ?? (json.data?.item ? 1 : 0);
        if (json.errors?.length) out.error = redactSecrets(json.errors.map((x) => x.message).join('; ')).slice(0, 300);
      }
    } catch (e) {
      out.error = describeSourceError(e, 300);
    }
    out.ms = Date.now() - t0;
    steps.push(out);
  }
  return steps;
}

async function diagnoseSearch(token: string, keyword: string): Promise<NonNullable<OwnerClanDiagnosis['search']>> {
  const url = new URL(GRAPHQL_URL);
  url.searchParams.set('query', ALL_ITEMS_SEARCH_QUERY);
  url.searchParams.set('variables', JSON.stringify({ s: keyword, n: 20, min: null, max: null }));
  const href = url.toString();
  const direct: NonNullable<OwnerClanDiagnosis['search']>['direct'] = { httpStatus: null, ms: null, urlLength: href.length, edges: null, tokenFp: tokenFp(token) };
  const t0 = Date.now();
  try {
    const res = await fetch(href, { cache: 'no-store', method: 'GET', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) });
    direct.httpStatus = res.status;
    const body = await res.text();
    direct.ms = Date.now() - t0;
    try {
      const json = JSON.parse(body) as { data?: { allItems?: { edges?: unknown[] } }; errors?: Array<{ message: string }> };
      direct.edges = json.data?.allItems?.edges?.length ?? null;
      if (json.errors?.length) direct.error = redactSecrets(json.errors.map((x) => x.message).join('; ')).slice(0, 200);
      if (!res.ok) direct.bodyExcerpt = excerpt(body);
    } catch {
      direct.bodyExcerpt = excerpt(body);
    }
  } catch (e) {
    direct.ms = Date.now() - t0;
    direct.error = describeSourceError(e, 200);
  }

  const t1 = Date.now();
  const adapter: NonNullable<OwnerClanDiagnosis['search']>['adapter'] = { ms: 0, count: null };
  try {
    const r = await ownerClanAdapter.searchItems({ keyword, page: 1, pageSize: 20 });
    adapter.count = r.items.length;
  } catch (e) {
    adapter.error = describeSourceError(e, 400);
  }
  adapter.ms = Date.now() - t1;
  return { keyword, direct, adapter };
}

// Singleton instance for convenience.
export const ownerClanAdapter = new OwnerClanAdapter();
