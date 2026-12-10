// src/lib/products/seller-code-parse.ts
// ============================================================================
// SELLER_CODE_PARSE_2026-12-09 (D-LINK-1) — read the Naver sellerManagementCode
// the operator already typed for every listing and recover the supplier and
// the supplier's product number from it. Measured on all 395 live store
// products (read-only search, 2026-12-09):
//   "DMM_51652216"       -> platform DMM, supplier product 51652216 (386 of 395 incl. OWC form)
//   "DMM-HIV-61550394"   -> platform DMM, supplier abbr HIV, product 61550394 (app convention)
//   "OWC-WFIZ1DF"        -> platform OWC, supplier product WFIZ1DF (OwnerClan code)
// The supplier product number is what inventory polling / source-gone use, so
// recovering it turns a "blind" imported listing into a trackable one.
// Pure; no I/O.
// ============================================================================

// H (2026-12-10, spec §H + #410) — re-measured against all 395 live codes; 17
// did not parse. Rules (alias table only, no guessed mappings):
//   - whitespace after a separator is dropped ("OWC_ WFIW2PG"), prefixes are
//     case-insensitive ("dmgg43339064", glued with no separator)
//   - aliases: OWC/ONCL -> OWC, DMM/DOMEME/DMGG -> DMM
//   - bundles ("DMM_18450868_51494509", "DMM_36443981-36753075",
//     "OWC_WFIW2PG-WFIW2R4"): first code = supplierProductCode (polled), the rest
//     -> extraCodes. A piece under another prefix ("...-TRHB2B_336188") is dropped.
//   - OwnerClan codes (W + 6 alnum) are taken from anywhere in the text when
//     nothing else matched ("카키 : W82AF8B | 화이트 : W7C6CAC" -> W82AF8B + extra).
//   - unknown prefixes (TRHB2B, domepartner — Q-SUP-1) keep the raw platform
//     but return no product code, so nothing is polled with a wrong adapter.
// Pure; no I/O.

export interface ParsedSellerCode {
  platform: string | null;          // 'DMM' | 'OWC' | raw uppercase prefix when unknown
  supplierAbbr: string | null;      // only for the app convention PLAT-ABBR-NO
  supplierProductCode: string | null;
  /** Further supplier items of a bundled / per-option listing (first one is supplierProductCode). */
  extraCodes: string[];
  /**
   * K (2026-12-10, #411): the whole priority chain across supported platforms,
   * in order — e.g. "DMM_1-OWC_WAB1234" -> [DMM:1, OWC:WAB1234]. Codes of
   * closed platforms are left out (they can never be bought again).
   */
  chain: Array<{ platform: string; code: string }>;
  /** Closed / legacy platforms seen in the code (TRHB2B, DOMEPARTNER). */
  closedPlatforms: string[];
}

/** Platforms with a source adapter — only these get a product code. */
export const SUPPORTED_SUPPLIER_PLATFORMS = new Set(['DMM', 'OWC']);

/**
 * K (2026-12-10, operator): suppliers that cannot be bought from any more.
 * TRHB2B = TrendHunter B2B (site closed); DOMEPARTNER = Domepartner (listed
 * before the seller-code rule). A store listing whose seller code has only
 * these needs a new supplier (disposition RESOURCE, closed-source copy).
 */
export const CLOSED_PLATFORMS = new Set(['TRHB2B', 'DOMEPARTNER']);

const APP_CONVENTION = /^([A-Za-z]{2,5})-([A-Z0-9]{2,4})-(\d{5,})$/;
const PREFIXED = /^([A-Za-z][A-Za-z0-9]{1,11})[_-](.+)$/;
const GLUED = /^([A-Za-z]{2,12})(\d{5,})$/;
const OWC_CODE_ANYWHERE = /(?<![A-Za-z0-9])W[A-Z0-9]{6}(?![A-Za-z0-9])/g;

/** Prefix aliases seen in the store -> the adapter platform code. */
const PLATFORM_ALIAS: Record<string, string> = {
  DMM: 'DMM',
  DMGG: 'DMM',
  DOMEME: 'DMM',
  OWC: 'OWC',
  ONCL: 'OWC',
};

export function normalizePlatform(prefix: string): string {
  const up = prefix.toUpperCase();
  return PLATFORM_ALIAS[up] ?? up;
}

function isCodeFor(platform: string, token: string): boolean {
  if (platform === 'DMM') return /^\d{5,}$/.test(token);
  if (platform === 'OWC') return /^W[A-Z0-9]{6}$/.test(token.toUpperCase());
  return /\d/.test(token);
}

// "NAVER-<originNo>" is the app's own sku for imported listings, not a supplier code.
const NOT_A_SUPPLIER_PLATFORM = new Set(['NAVER']);

type Entry = { platform: string; code: string };

function normCode(platform: string, code: string): string {
  return platform === 'OWC' ? code.toUpperCase() : code;
}

/**
 * entries = every (platform, code) token in order; the primary platform is
 * the first SUPPORTED entry's (or the leading prefix when there is none).
 */
function result(lead: string | null, entries: Entry[], abbr: string | null = null, closedSeen: string[] = []): ParsedSellerCode {
  const closedPlatforms = Array.from(new Set([...closedSeen, ...(lead && CLOSED_PLATFORMS.has(lead) ? [lead] : [])]));
  if (!lead || NOT_A_SUPPLIER_PLATFORM.has(lead)) {
    return { platform: null, supplierAbbr: null, supplierProductCode: null, extraCodes: [], chain: [], closedPlatforms: [] };
  }
  const seen = new Set<string>();
  const chain: Entry[] = [];
  for (const e of entries) {
    if (!SUPPORTED_SUPPLIER_PLATFORMS.has(e.platform)) continue;
    const entry = { platform: e.platform, code: normCode(e.platform, e.code) };
    const k = `${entry.platform}:${entry.code}`;
    if (seen.has(k)) continue;
    seen.add(k);
    chain.push(entry);
  }
  if (chain.length === 0) {
    // Unknown / closed platform: keep the raw prefix for the operator, no code (#410).
    return { platform: lead, supplierAbbr: null, supplierProductCode: null, extraCodes: [], chain: [], closedPlatforms };
  }
  const platform = chain[0].platform;
  const same = chain.filter((e) => e.platform === platform).map((e) => e.code);
  return {
    platform,
    supplierAbbr: platform === lead ? abbr : null,
    supplierProductCode: same[0],
    extraCodes: same.slice(1),
    chain,
    closedPlatforms,
  };
}

export function parseSellerManagementCode(raw: string | null | undefined): ParsedSellerCode {
  const code = String(raw ?? '').trim().replace(/([_-])\s+/g, '$1');
  if (!code) return result(null, []);

  let m = code.match(APP_CONVENTION);
  if (m) {
    const platform = normalizePlatform(m[1]);
    return result(platform, [{ platform, code: m[3] }], m[2]);
  }

  m = code.match(PREFIXED);
  if (m) {
    const platform = normalizePlatform(m[1]);
    // Walk the tail tokens; a token that is not a code of the current platform
    // and looks like a prefix switches platform (K: its codes join the chain
    // when that platform is supported; closed platforms are only recorded).
    const entries: Entry[] = [];
    const closed: string[] = [];
    let current = platform;
    for (const tok of m[2].split(/[-_]/).map((t) => t.trim()).filter(Boolean)) {
      if (isCodeFor(current, tok)) {
        entries.push({ platform: current, code: tok });
      } else if (/^[A-Za-z]+\d+$/.test(tok) && isCodeFor(normalizePlatform(tok.replace(/\d+$/, '')), tok.replace(/^[A-Za-z]+/, ''))) {
        // glued prefix inside a chain, e.g. "...-dmgg123456"
        current = normalizePlatform(tok.replace(/\d+$/, ''));
        entries.push({ platform: current, code: tok.replace(/^[A-Za-z]+/, '') });
      } else if (/^[A-Za-z][A-Za-z0-9]*$/.test(tok)) {
        current = normalizePlatform(tok);
      }
      if (CLOSED_PLATFORMS.has(current)) closed.push(current);
    }
    return result(platform, entries, null, closed);
  }

  m = code.match(GLUED);
  if (m) {
    const platform = normalizePlatform(m[1]);
    return result(platform, [{ platform, code: m[2] }]);
  }

  const owc = code.match(OWC_CODE_ANYWHERE);
  if (owc && owc.length > 0) return result('OWC', Array.from(new Set(owc)).map((c) => ({ platform: 'OWC', code: c })));

  return result(null, []);
}

/** Placeholder supplier for imports whose real supplier is not yet known. */
export const UNASSIGNED_SUPPLIER = {
  code: 'UNASSIGNED',
  abbr: 'UNK',
} as const;

/**
 * K: the store seller code points only at closed suppliers — nothing in it can
 * be bought again, so the listing needs a new supplier. A chain that still has
 * a supported code is NOT closed (the chain is tracked instead, J).
 */
export function isClosedSourceCode(raw: string | null | undefined): boolean {
  const p = parseSellerManagementCode(raw);
  return p.chain.length === 0 && p.closedPlatforms.length > 0;
}

/**
 * L (D-CODE-1, 2026-12-11): a seller code written per option — e.g.
 * "카키 : W82AF8B | 화이트 : W7C6CAC" — means each option has its own supplier
 * item. Such a listing keeps its main code; a new source goes into the Naver
 * option's seller management code (sellerManagerCode) instead.
 * Returns the option -> code pairs, or [] when the code is not per-option.
 */
export function parsePerOptionSellerCode(raw: string | null | undefined): Array<{ option: string; code: string }> {
  const s = String(raw ?? '').trim();
  if (!s.includes('|') && !/[:：].+[:：]/.test(s)) return [];
  const pairs = s
    .split('|')
    .map((part) => part.split(/[:：]/))
    .filter((kv) => kv.length === 2 && kv[0].trim() && kv[1].trim())
    .map(([option, code]) => ({ option: option.trim(), code: code.trim() }));
  return pairs.length >= 2 ? pairs : [];
}
