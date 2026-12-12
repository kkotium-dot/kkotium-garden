// src/lib/sources/substitute-finder.ts
// ============================================================================
// SUBSTITUTE_FINDER_2026-12-09 (D-SOURCE-1) — when a listing's supplier item is
// gone or ended, find the SAME item sold by other Domeggook sellers so the
// operator can swap the supply source while the store listing (reviews, rank)
// stays untouched.
//
// Flow: keyword search (getItemList) with 2 keyword lengths -> drop the current
// supplier item -> rank by name-token overlap -> confirm the top hits with the
// bulk inventory call (on sale + stock + live supply price + seller).
// Read-only. Uses the adapter only (no new API surface).
// ============================================================================

import type { SourceAdapter, ItemSummary } from './source-adapter';
import { describeSourceError } from './source-adapter';
import { getAdapter } from './index';

export interface SubstituteSource {
  /** Supplier platform of the candidate ('DMM' | 'OWC'). */
  platform: string;
  productNo: string;
  name: string;
  sellerId: string | null;
  sellerName: string | null;
  supplierPrice: number | null;
  qty: number;
  status: string;
  similarity: number;      // 0..1 name-token overlap with the current listing
  grossMarginPct: number | null; // (salePrice - supplierPrice) / salePrice, before fees/shipping
  url: string;
  thumbUrl: string;
}

const STATUS_ACTIVE = '판매중'; // on sale
const SEARCH_PAGE_SIZE = 40;
const CONFIRM_TOP = 12;
const RETURN_TOP = 6;
const MIN_SIMILARITY = 0.2;

function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[\[\]【】()<>《》"'.,/+!~_-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  // Korean listing titles glue words together ("기저귀휴지통"), so a token also
  // counts when one contains the other (min length 2, already filtered).
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) { inter += 1; continue; }
    for (const u of tb) { if (u.includes(t) || t.includes(u)) { inter += 0.6; break; } }
  }
  return Math.min(1, inter / Math.min(ta.size, tb.size));
}

/**
 * N2 (2026-12-12, approved): per-platform search pacing. OwnerClan throttles
 * ("Too many requests") and answers slowly, so it gets at most 2 keywords
 * (title head 3 words, then the 3 longest words), 1.2s between its calls and a
 * 35s total budget (operator 12-12: raised from 15s after most local searches
 * took longer than 15s; OwnerClan is its own request, so Domeggook is not held).
 * Domeggook keeps the wider keyword set.
 */
export interface SearchPacing {
  /** Keyword set: 'wide' = head 3/head 2/3 longest singles; 'narrow' = head 3 + 3 longest joined. */
  keywords: 'wide' | 'narrow';
  /** Minimum gap between this platform's calls (ms). */
  gapMs: number;
  /** Total time for this platform (ms). */
  budgetMs: number;
}
const DEFAULT_PACING: SearchPacing = { keywords: 'wide', gapMs: 0, budgetMs: 20_000 };
export const PLATFORM_PACING: Record<string, SearchPacing> = {
  DMM: DEFAULT_PACING,
  OWC: { keywords: 'narrow', gapMs: 1_200, budgetMs: 35_000 },
};

export function substituteKeywords(name: string, mode: SearchPacing['keywords']): string[] {
  const words = tokens(name);
  // Keyword variants: the title head (most specific) plus the three longest
  // single tokens (usually the product nouns). Exact multi-word queries often
  // return nothing for a removed item, single nouns keep recall.
  const longest = [...words].sort((x, y) => y.length - x.length).slice(0, 3);
  const list = mode === 'narrow'
    ? [words.slice(0, 3).join(' '), longest.join(' ')]
    : [words.slice(0, 3).join(' '), words.slice(0, 2).join(' '), ...longest];
  return Array.from(new Set(list)).filter(Boolean);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function findSubstituteSources(
  adapter: SourceAdapter,
  listing: { name: string; salePrice: number; currentProductNo: string | null },
  pacing: SearchPacing = PLATFORM_PACING[adapter.platformCode] ?? DEFAULT_PACING,
): Promise<SubstituteSource[]> {
  const keywords = substituteKeywords(listing.name, pacing.keywords);
  let lastCall = 0;
  const paced = async <T>(fn: () => Promise<T>): Promise<T> => {
    const wait = lastCall + pacing.gapMs - Date.now();
    if (lastCall > 0 && wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      lastCall = Date.now();
    }
  };
  // Z (2026-12-12): OwnerClan only — a supply price above our sale price is a
  // sure loss, so ask the provider to drop those (smaller, faster answer).
  // Domeggook keeps its unfiltered search (loss rows are only sorted last).
  const maxSupply = adapter.platformCode === 'OWC' && listing.salePrice > 0 ? Math.round(listing.salePrice) : undefined;
  const pool = new Map<string, ItemSummary>();
  const failures: unknown[] = [];
  for (const kw of keywords) {
    try {
      const res = await paced(() => adapter.searchItems({ keyword: kw, sortBy: 'popular', page: 1, pageSize: SEARCH_PAGE_SIZE, maxPrice: maxSupply }));
      for (const it of res.items) if (it.productNo && it.productNo !== listing.currentProductNo) pool.set(it.productNo, it);
    } catch (e) {
      // A failed keyword variant must not hide the other variant's results.
      failures.push(e);
    }
  }
  // N (2026-12-12): every variant failed = the platform failed (prod OwnerClan
  // 12-11 returned 0 candidates with errors [] in 3.4s). Throw so the caller
  // lists the reason instead of showing a clean "nothing found".
  if (failures.length > 0 && failures.length === keywords.length) {
    throw new Error(`all ${keywords.length} searches failed: ${describeSourceError(failures[0], 240)}`);
  }
  const ranked = Array.from(pool.values())
    .map((it) => ({ it, sim: nameSimilarity(listing.name, it.name) }))
    .filter((r) => r.sim >= MIN_SIMILARITY)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, CONFIRM_TOP);
  if (ranked.length === 0) return [];

  const snaps = await paced(() => adapter.getInventory(ranked.map((r) => r.it.productNo)));
  const byNo = new Map(snaps.map((s) => [s.productNo, s]));
  const out: SubstituteSource[] = [];
  for (const { it, sim } of ranked) {
    const s = byNo.get(it.productNo);
    if (!s || s.status !== STATUS_ACTIVE || s.qty <= 0) continue;
    const supply = s.supplierPrice ?? it.supplierPrice ?? null;
    out.push({
      platform: adapter.platformCode,
      productNo: it.productNo,
      name: it.name,
      sellerId: s.sellerId ?? it.sellerId ?? null,
      sellerName: s.sellerName ?? it.sellerNick ?? null,
      supplierPrice: supply,
      qty: s.qty,
      status: s.status,
      similarity: Math.round(sim * 100) / 100,
      grossMarginPct: supply && listing.salePrice > 0 ? Math.round(((listing.salePrice - supply) / listing.salePrice) * 1000) / 10 : null,
      url: it.sourceUrl || `https://domeme.domeggook.com/s/${it.productNo}`,
      thumbUrl: it.thumbUrl,
    });
  }
  // Loss-making candidates (supply above sale price) go last; similarity decides otherwise.
  out.sort((a, b) => Number((a.grossMarginPct ?? 0) < 0) - Number((b.grossMarginPct ?? 0) < 0) || b.similarity - a.similarity);
  return out.slice(0, RETURN_TOP);
}

// H (2026-12-10): OwnerClan parity — search every platform that implements
// searchItems and merge. A platform that fails (not configured, auth, network)
// only drops its own candidates. Default order: Domeggook first, then OwnerClan.
export const SUBSTITUTE_PLATFORMS = ['DMM', 'OWC'] as const;
// Per-platform time limit comes from PLATFORM_PACING (DMM 20s, OWC 35s); the
// GET route allows 40s and the panel calls each platform separately (N2).

export async function findSubstituteSourcesMulti(
  listing: { name: string; salePrice: number; currentProductNo: string | null },
  platforms: readonly string[] = SUBSTITUTE_PLATFORMS,
): Promise<{ candidates: SubstituteSource[]; errors: Array<{ platform: string; error: string }> }> {
  const errors: Array<{ platform: string; error: string }> = [];
  const lists = await Promise.all(platforms.map(async (code) => {
    const adapter = getAdapter(code);
    if (!adapter) { errors.push({ platform: code, error: 'adapter not registered' }); return []; }
    try {
      // OwnerClan reads were measured to hang up to the 15s fetch timeout per
      // call (12-10); one slow platform must not hold the other's results.
      const budgetMs = (PLATFORM_PACING[code] ?? DEFAULT_PACING).budgetMs;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout ${budgetMs}ms`)), budgetMs); });
      try {
        return await Promise.race([findSubstituteSources(adapter, listing), timeout]);
      } finally {
        clearTimeout(timer);
      }
    } catch (e) {
      errors.push({ platform: code, error: describeSourceError(e, 300) });
      return [];
    }
  }));
  const merged = lists.flat();
  merged.sort((a, b) => Number((a.grossMarginPct ?? 0) < 0) - Number((b.grossMarginPct ?? 0) < 0) || b.similarity - a.similarity);
  return { candidates: merged.slice(0, RETURN_TOP), errors };
}
