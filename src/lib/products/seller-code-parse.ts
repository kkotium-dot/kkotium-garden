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
}

/** Platforms with a source adapter — only these get a product code. */
export const SUPPORTED_SUPPLIER_PLATFORMS = new Set(['DMM', 'OWC']);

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

function result(platform: string | null, codes: string[], abbr: string | null = null): ParsedSellerCode {
  if (!platform || NOT_A_SUPPLIER_PLATFORM.has(platform)) {
    return { platform: null, supplierAbbr: null, supplierProductCode: null, extraCodes: [] };
  }
  if (!SUPPORTED_SUPPLIER_PLATFORMS.has(platform) || codes.length === 0) {
    // Unknown platform: keep the raw prefix for the operator, no code (#410).
    return { platform, supplierAbbr: null, supplierProductCode: null, extraCodes: [] };
  }
  const norm = platform === 'OWC' ? codes.map((c) => c.toUpperCase()) : codes;
  return { platform, supplierAbbr: abbr, supplierProductCode: norm[0], extraCodes: norm.slice(1) };
}

export function parseSellerManagementCode(raw: string | null | undefined): ParsedSellerCode {
  const code = String(raw ?? '').trim().replace(/([_-])\s+/g, '$1');
  if (!code) return result(null, []);

  let m = code.match(APP_CONVENTION);
  if (m) return result(normalizePlatform(m[1]), [m[3]], m[2]);

  m = code.match(PREFIXED);
  if (m) {
    const platform = normalizePlatform(m[1]);
    // Walk the tail tokens; a token that is not a code of the current platform
    // and looks like a prefix switches platform — its codes are not ours.
    const codes: string[] = [];
    let current = platform;
    for (const tok of m[2].split(/[-_]/).map((t) => t.trim()).filter(Boolean)) {
      if (isCodeFor(current, tok)) {
        if (current === platform) codes.push(tok);
      } else if (/^[A-Za-z][A-Za-z0-9]*$/.test(tok)) {
        current = normalizePlatform(tok);
      }
    }
    return result(platform, codes);
  }

  m = code.match(GLUED);
  if (m) return result(normalizePlatform(m[1]), [m[2]]);

  const owc = code.match(OWC_CODE_ANYWHERE);
  if (owc && owc.length > 0) return result('OWC', Array.from(new Set(owc)));

  return result(null, []);
}

/** Placeholder supplier for imports whose real supplier is not yet known. */
export const UNASSIGNED_SUPPLIER = {
  code: 'UNASSIGNED',
  abbr: 'UNK',
} as const;
