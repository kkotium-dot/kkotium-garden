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

export interface ParsedSellerCode {
  platform: string | null;          // 'DMM' | 'OWC' | other uppercase prefix
  supplierAbbr: string | null;      // only for the app convention PLAT-ABBR-NO
  supplierProductCode: string | null;
}

const APP_CONVENTION = /^([A-Z]{2,5})-([A-Z0-9]{2,4})-([A-Za-z0-9]+)$/;
const PLATFORM_UNDERSCORE = /^([A-Z]{2,5})_([A-Za-z0-9]+)$/;
const PLATFORM_DASH = /^([A-Z]{2,5})-([A-Za-z0-9]{4,})$/;

export function parseSellerManagementCode(raw: string | null | undefined): ParsedSellerCode {
  const code = String(raw ?? '').trim();
  const empty: ParsedSellerCode = { platform: null, supplierAbbr: null, supplierProductCode: null };
  if (!code) return empty;
  let m = code.match(APP_CONVENTION);
  if (m) return { platform: m[1], supplierAbbr: m[2], supplierProductCode: m[3] };
  m = code.match(PLATFORM_UNDERSCORE);
  if (m) return { platform: m[1], supplierAbbr: null, supplierProductCode: m[2] };
  m = code.match(PLATFORM_DASH);
  if (m) return { platform: m[1], supplierAbbr: null, supplierProductCode: m[2] };
  return empty;
}

/** Placeholder supplier for imports whose real supplier is not yet known. */
export const UNASSIGNED_SUPPLIER = {
  code: 'UNASSIGNED',
  abbr: 'UNK',
} as const;
