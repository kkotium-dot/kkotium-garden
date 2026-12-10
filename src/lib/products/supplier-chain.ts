// src/lib/products/supplier-chain.ts
// ============================================================================
// J (2026-12-10, #411) — the store seller code is a PRIORITY CHAIN:
// "DMM_A-B" = track A; when A has ended at the supplier, track B. The app
// follows the chain internally only (it never writes to the store, #409).
//
// Storage: Product.supplier_code_chain = ["DMM:A", "DMM:B"] (order kept).
// supplier_product_code / supplier_platform_code = the entry tracked now.
//
// No new verdict: "ended" reuses disposition.ts SUPPLIER_ENDED_STATUSES; a
// lookup failure (unknown / error) never moves the chain — we only switch on
// a confirmed reading (#260).
// Pure; no I/O.
// ============================================================================

import { SUPPLIER_ENDED_STATUSES } from './disposition';

export interface ChainEntry {
  platform: string;
  code: string;
}

export function chainKey(e: ChainEntry): string {
  return `${e.platform}:${e.code}`;
}

export function parseChainEntry(raw: string): ChainEntry | null {
  const i = raw.indexOf(':');
  if (i <= 0 || i === raw.length - 1) return null;
  return { platform: raw.slice(0, i), code: raw.slice(i + 1) };
}

/** Chain of a product; a product without a stored chain is a 1-entry chain. */
export function chainOf(p: {
  supplier_code_chain?: string[] | null;
  supplier_product_code?: string | null;
  supplier_platform_code?: string | null;
}): ChainEntry[] {
  const stored = (p.supplier_code_chain ?? [])
    .map(parseChainEntry)
    .filter((e): e is ChainEntry => !!e);
  if (stored.length > 0) return stored;
  if (!p.supplier_product_code) return [];
  // Legacy rows default to DMM (same rule as the poller).
  return [{ platform: p.supplier_platform_code ?? 'DMM', code: p.supplier_product_code }];
}

export interface ChainReading {
  status?: string | null;
  qty: number;
}

const LOOKUP_FAILURE_STATUSES = ['unknown', 'error'];

export function isEndedAtSupplier(r: ChainReading): boolean {
  return !!r.status && SUPPLIER_ENDED_STATUSES.includes(r.status);
}

function isLookupFailure(r: ChainReading | undefined): boolean {
  return !r || !r.status || LOOKUP_FAILURE_STATUSES.includes(r.status);
}

/**
 * Which chain entry to track now. Walks the chain in order and returns the
 * first entry that has not ended at the supplier (so the 1st choice wins back
 * as soon as it is on sale again). If an entry before that is unreadable, the
 * current entry is kept — no switch on uncertainty. If every entry has ended,
 * the current entry is kept (its 'ended' reading drives RESOURCE as before).
 */
export function pickTrackedEntry(
  chain: ChainEntry[],
  readings: Map<string, ChainReading>,
  current: ChainEntry,
): { entry: ChainEntry; rank: number; allEnded: boolean } {
  const currentRank = Math.max(0, chain.findIndex((e) => chainKey(e) === chainKey(current)));
  for (let i = 0; i < chain.length; i++) {
    const r = readings.get(chainKey(chain[i]));
    if (isLookupFailure(r)) return { entry: current, rank: currentRank, allEnded: false };
    if (isEndedAtSupplier(r!)) continue;
    return { entry: chain[i], rank: i, allEnded: false };
  }
  return { entry: current, rank: currentRank, allEnded: true };
}

/** 1-based rank of the tracked code within the chain (1 = operator's 1st choice). */
export function chainRankOf(chain: string[] | null | undefined, platform: string | null, code: string | null): number | null {
  if (!chain || chain.length < 2 || !code) return null;
  const idx = chain.indexOf(`${platform ?? 'DMM'}:${code}`);
  return idx >= 0 ? idx + 1 : null;
}

// L (2026-12-11) — the standard store seller code for a chain, in the
// operator's notation (DOMAIN_FACTS §판매자코드): consecutive codes of one
// platform share its prefix -> "DMM_111-222-OWC_WAB1234". parseSellerManagementCode
// reads it back to the same chain. Naver allows up to 100 characters; trailing
// (lowest-priority) entries are dropped to fit.
export const SELLER_CODE_MAX_LEN = 100;

export function formatSellerCode(chain: ChainEntry[], maxLen: number = SELLER_CODE_MAX_LEN): string {
  const render = (entries: ChainEntry[]) => {
    const parts: string[] = [];
    let prev: string | null = null;
    for (const e of entries) {
      parts.push(e.platform === prev ? e.code : `${e.platform}_${e.code}`);
      prev = e.platform;
    }
    return parts.join('-');
  };
  let n = chain.length;
  while (n > 1 && render(chain.slice(0, n)).length > maxLen) n -= 1;
  return render(chain.slice(0, n));
}
