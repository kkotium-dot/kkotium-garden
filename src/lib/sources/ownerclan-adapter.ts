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

import { prisma } from '@/lib/prisma';
import { decryptCredential } from '@/lib/security/credential-crypto';
import {
  SourceAdapter,
  ItemDetail,
  SearchFilter,
  ItemListResult,
  InventorySnapshot,
  Category,
  OrderRequest,
  OrderResult,
  SourceAdapterError,
  notImplemented,
} from './source-adapter';

const PLATFORM_CODE = 'OWC';
const PLATFORM_NAME = 'OwnerClan';

const AUTH_URL = 'https://auth.ownerclan.com/auth';
const GRAPHQL_URL = 'https://api.ownerclan.com/v1/graphql';
const FETCH_TIMEOUT_MS = 15_000;

// In-memory JWT cache (per server instance). OwnerClan JWT TTL is not
// documented in the manual, so we conservatively re-auth every 50 minutes
// rather than trusting an unverified long cache (#231 — don't assume
// undocumented behavior).
const TOKEN_TTL_MS = 50 * 60 * 1000;
let cachedToken: { token: string; issuedAt: number } | null = null;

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
    res = await fetch(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service: 'ownerclan', userType: 'seller', username, password }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (e) {
    throw new SourceAdapterError(PLATFORM_CODE, 'Network', 'Network error contacting OwnerClan auth endpoint.', e);
  }

  if (!res.ok) {
    // Surface the raw response body for diagnosis — OwnerClan's manual does
    // not document error response shape, and a generic "401" alone doesn't
    // tell us whether it's wrong credentials vs. a missing required field vs.
    // an IP/account-not-provisioned block (#231 — don't guess, show the
    // actual server message).
    const bodyText = await res.text().catch(() => '');
    const kind = res.status === 401 || res.status === 403 ? 'AuthFailed' : 'BadResponse';
    throw new SourceAdapterError(
      PLATFORM_CODE,
      kind,
      `OwnerClan auth returned HTTP ${res.status}. Body: ${bodyText.slice(0, 500)}`,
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

/**
 * Execute a GraphQL query against OwnerClan's single endpoint using GET
 * (per manual: reads use GET with `query` as a URL param). Auto-retries once
 * with a forced re-auth if the first attempt gets a 401 (token expired
 * earlier than our TTL estimate).
 */
async function fetchGraphQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const run = async (token: string): Promise<Response> => {
    const url = new URL(GRAPHQL_URL);
    url.searchParams.set('query', query);
    if (variables) url.searchParams.set('variables', JSON.stringify(variables));
    return fetch(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  };

  let token = await getToken();
  let res: Response;
  try {
    res = await run(token);
  } catch (e) {
    throw new SourceAdapterError(PLATFORM_CODE, 'Network', 'Network error contacting OwnerClan GraphQL endpoint.', e);
  }

  if (res.status === 401) {
    // Token expired sooner than expected — force re-auth once.
    cachedToken = null;
    token = await getToken();
    try {
      res = await run(token);
    } catch (e) {
      throw new SourceAdapterError(PLATFORM_CODE, 'Network', 'Network error on OwnerClan GraphQL retry.', e);
    }
  }

  if (!res.ok) {
    throw new SourceAdapterError(PLATFORM_CODE, 'BadResponse', `OwnerClan GraphQL returned HTTP ${res.status}.`);
  }

  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors && json.errors.length > 0) {
    throw new SourceAdapterError(
      PLATFORM_CODE,
      'BadResponse',
      `OwnerClan GraphQL errors: ${json.errors.map((e) => e.message).join('; ')}`,
    );
  }
  if (json.data === undefined) {
    throw new SourceAdapterError(PLATFORM_CODE, 'BadResponse', 'OwnerClan GraphQL response missing data field.');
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

const PRODUCT_URL = (key: string) => `https://www.ownerclan.com/V2/product/view.php?selfcode=${encodeURIComponent(key)}`;
const SEARCH_MAX_PAGE_SIZE = 50;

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
      data = await fetchGraphQL<{ item: OwnerClanItem | null }>(query, { key: productNo });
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
      options: (it.options ?? []).map((o) => ({
        name: optionLabel(o),
        qty: o.quantity ?? 0,
        addPrice: typeof o.price === 'number' && typeof it.price === 'number' ? Math.max(0, Math.round(o.price - it.price)) : 0,
      })),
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
    const query = `query($s: String, $n: Int, $min: Int, $max: Int) { allItems(first: $n, search: $s, status: available, minPrice: $min, maxPrice: $max) { edges { node { key name price production metadata images(size: small) } } } }`;
    const data = await fetchGraphQL<{ allItems: { edges: Array<{ node: OwnerClanItem | null } | null> } | null }>(query, {
      s: filter.keyword ?? '',
      n: pageSize,
      min: filter.minPrice ?? null,
      max: filter.maxPrice ?? null,
    });
    const nodes = (data.allItems?.edges ?? []).map((e) => e?.node).filter((n): n is OwnerClanItem => !!n && !!n.key);
    return {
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
  }

  /**
   * Bulk inventory via itemsByKeys (documented: up to 5000 keys/call).
   * Returns qty=-1/status='unknown' for any key OwnerClan doesn't return
   * (never silently drops — caller expects same-length coverage, #260).
   */
  async getInventory(productNos: string[]): Promise<InventorySnapshot[]> {
    if (productNos.length === 0) return [];
    const query = `query($keys: [ID!]!) { itemsByKeys(keys: $keys) { key price status production metadata options { price quantity } } }`;
    const polledAt = new Date();
    let data: { itemsByKeys: OwnerClanItem[] };
    try {
      data = await fetchGraphQL<{ itemsByKeys: OwnerClanItem[] }>(query, { keys: productNos });
    } catch (err) {
      // POISON_BATCH_2026-12-09 (same root cause as the Domeggook adapter):
      // one bad key made the whole itemsByKeys call fail, so every product in
      // the batch read as an error (3 OwnerClan listings on 12-09 21:00). Fall
      // back to one call per key so a single bad key only affects itself.
      if (productNos.length === 1) throw err;
      // Sequential on purpose: parallel single calls were measured to fail
      // (one of three returned nothing), most likely provider throttling.
      const parts: InventorySnapshot[] = [];
      for (const no of productNos) {
        try {
          parts.push((await this.getInventory([no]))[0]);
        } catch {
          parts.push({ productNo: no, qty: -1, status: 'unknown', supplierPrice: null, polledAt });
        }
      }
      return parts;
    }
    const byKey = new Map(data.itemsByKeys.map((it) => [it.key, it]));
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

// Singleton instance for convenience.
export const ownerClanAdapter = new OwnerClanAdapter();
