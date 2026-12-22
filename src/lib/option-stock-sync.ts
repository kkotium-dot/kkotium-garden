// src/lib/option-stock-sync.ts
// ============================================================================
// T (2026-12-12): daily per-option supplier stock read, so the "option sold
// out N" badge (G) has data. Called by /api/cron/option-stock-sync.
//
// Storage: inventory_snapshots.option_stock on the product's latest snapshot
// (the row the 00:00 UTC inventory poll wrote). No new snapshot rows, so the
// source-gone / out-of-stock day counts are untouched.
//
// Rotation (no extra state table — the stored checkedAt IS the cursor):
//   tier 0  never read
//   tier 1  multi-option (total > 1) or last read failed, oldest first
//   tier 2  0-1 option, re-checked every SINGLE_RECHECK_DAYS
//   skip    read within FRESH_HOURS, or 0-1 option read recently
// Work stops starting new reads at START_CUTOFF_MS; each read is capped at
// READ_TIMEOUT_MS, so the run ends inside the 50 s budget. Whatever is left
// moves up the queue the next day.
//
// #409: read and display only. No store write, no Discord.
// ============================================================================

import { prisma } from '@/lib/prisma';
import { getAdapter } from '@/lib/sources';
import { describeSourceError } from '@/lib/sources/source-adapter';
import { chainOf } from '@/lib/products/supplier-chain';
import { SUPPLIER_ENDED_STATUSES } from '@/lib/products/disposition';
import { summarizeOptionStock, type OptionStockSummary } from '@/lib/sources/option-stock';

export interface StoredOptionStock extends OptionStockSummary {
  checkedAt: string;
  platform: string;
  productNo: string;
  /** Read failure reason (no secrets). Summary fields are 0 when set. */
  error: string | null;
}

export const OPTION_STOCK_BUDGET_MS = 50_000;
const START_CUTOFF_MS = 42_000;
const READ_TIMEOUT_MS = 8_000;
const CONCURRENCY = 4;
/** Min gap between request starts per platform (DMM 180/min bucket, OWC N2 pacing). */
const PLATFORM_GAP_MS: Record<string, number> = { DMM: 350, OWC: 1_200 };
const DEFAULT_GAP_MS = 1_000;
const FRESH_HOURS = 20;
const SINGLE_RECHECK_DAYS = 7;
const SNAPSHOT_LOOKBACK_DAYS = 14;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const MAX_ERRORS = 15;

/** Parse a stored JSON value back into StoredOptionStock (null when malformed). */
export function parseStoredOptionStock(v: unknown): StoredOptionStock | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.checkedAt !== 'string' || typeof o.total !== 'number' || typeof o.soldOut !== 'number') return null;
  return {
    total: o.total,
    soldOut: o.soldOut,
    soldOutNames: Array.isArray(o.soldOutNames) ? o.soldOutNames.map((n) => String(n ?? '')) : [],
    allSoldOut: o.allSoldOut === true,
    checkedAt: o.checkedAt,
    platform: typeof o.platform === 'string' ? o.platform : '',
    productNo: typeof o.productNo === 'string' ? o.productNo : '',
    error: typeof o.error === 'string' ? o.error : null,
  };
}

export interface QueueCandidate {
  productId: string;
  snapshotId: string;
  platform: string;
  productNo: string;
  last: StoredOptionStock | null;
}

/** Pure: order candidates for today's run and drop the ones not due. */
export function planOptionStockQueue(cands: QueueCandidate[], now: number): QueueCandidate[] {
  const due: Array<{ c: QueueCandidate; tier: number; at: number }> = [];
  for (const c of cands) {
    const last = c.last;
    // The tracked code changed (chain switch) -> treat as never read.
    if (!last || last.productNo !== c.productNo) {
      due.push({ c, tier: 0, at: 0 });
      continue;
    }
    const at = Date.parse(last.checkedAt) || 0;
    const age = now - at;
    if (age < FRESH_HOURS * HOUR) continue;
    if (last.error || last.total > 1) {
      due.push({ c, tier: 1, at });
    } else if (age >= SINGLE_RECHECK_DAYS * DAY) {
      due.push({ c, tier: 2, at });
    }
  }
  due.sort((a, b) => a.tier - b.tier || a.at - b.at);
  return due.map((d) => d.c);
}

/** Platform of the tracked code: chain entry first, then the product's own platform. */
function trackedPlatform(
  p: { supplier_product_code: string | null; supplier_platform_code: string | null; supplier_code_chain: string[] },
  code: string,
): string {
  const hit = chainOf(p).find((e) => e.code === code);
  if (hit) return hit.platform;
  if (code === p.supplier_product_code) return p.supplier_platform_code ?? 'DMM';
  return /^W[A-Z0-9]{6}$/i.test(code) ? 'OWC' : 'DMM';
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export interface OptionStockSyncResult {
  candidates: number;
  due: number;
  read: number;
  partialSoldOut: number;
  failed: number;
  leftForTomorrow: number;
  /** Skipped: latest poll says ended / gone at the supplier. */
  skippedEnded: number;
  byPlatform: Record<string, number>;
  errors: string[];
  durationMs: number;
}

export async function syncOptionStock(): Promise<OptionStockSyncResult> {
  const startedAt = Date.now();
  const result: OptionStockSyncResult = {
    candidates: 0, due: 0, read: 0, partialSoldOut: 0, failed: 0, leftForTomorrow: 0, skippedEnded: 0,
    byPlatform: {}, errors: [], durationMs: 0,
  };

  const products = await prisma.product.findMany({
    where: { naverProductId: { not: null }, supplier_product_code: { not: null } },
    select: { id: true, supplier_product_code: true, supplier_platform_code: true, supplier_code_chain: true },
  });
  if (products.length === 0) {
    result.durationMs = Date.now() - startedAt;
    return result;
  }
  const ids = products.map((p) => p.id);
  const since = new Date(startedAt - SNAPSHOT_LOOKBACK_DAYS * DAY);

  // Latest snapshot per product (= tracked code) and its most recent option read.
  const snaps = await prisma.inventorySnapshot.findMany({
    where: { productId: { in: ids }, polledAt: { gte: since } },
    orderBy: { polledAt: 'desc' },
    select: { id: true, productId: true, productNo: true, status: true, optionStock: true },
  });
  const latest = new Map<string, (typeof snaps)[number]>();
  const lastRead = new Map<string, StoredOptionStock>();
  for (const s of snaps) {
    if (!latest.has(s.productId)) latest.set(s.productId, s);
    if (!lastRead.has(s.productId)) {
      const parsed = parseStoredOptionStock(s.optionStock);
      if (parsed) lastRead.set(s.productId, parsed);
    }
  }

  const cands: QueueCandidate[] = [];
  for (const p of products) {
    const snap = latest.get(p.id);
    if (!snap) continue;
    // U+ (2026-12-12): the latest poll says the item is gone / ended at the
    // supplier (disposition.ts SUPPLIER_ENDED_STATUSES) -> no options to read;
    // 12-12 run: most of the 21 failures were exactly these.
    if (snap.status && SUPPLIER_ENDED_STATUSES.includes(snap.status)) { result.skippedEnded += 1; continue; }
    // 12-23: OwnerClan options arrive with the inventory poll's bulk call, which
    // stores them on the snapshot. A per-item read here (8s limit, 13s+ answers)
    // never succeeded and wrote an error over the stored options.
    if (trackedPlatform(p, snap.productNo) === 'OWC') continue;
    cands.push({
      productId: p.id,
      snapshotId: snap.id,
      platform: trackedPlatform(p, snap.productNo),
      productNo: snap.productNo,
      last: lastRead.get(p.id) ?? null,
    });
  }
  result.candidates = cands.length;
  const queue = planOptionStockQueue(cands, startedAt);
  result.due = queue.length;

  const nextStartAt = new Map<string, number>();
  const pushError = (msg: string) => { if (result.errors.length < MAX_ERRORS) result.errors.push(msg); };
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      if (Date.now() - startedAt >= START_CUTOFF_MS) return;
      const c = queue[cursor];
      cursor += 1;

      // Per-platform pacing: reserve the next start slot before waiting.
      const gap = PLATFORM_GAP_MS[c.platform] ?? DEFAULT_GAP_MS;
      const slot = Math.max(Date.now(), nextStartAt.get(c.platform) ?? 0);
      nextStartAt.set(c.platform, slot + gap);
      if (slot > Date.now()) await new Promise((r) => setTimeout(r, slot - Date.now()));
      // Not started: it stays due and leads tomorrow's queue (counted in leftForTomorrow).
      if (Date.now() - startedAt >= START_CUTOFF_MS) return;

      const adapter = getAdapter(c.platform);
      let stored: StoredOptionStock;
      try {
        if (!adapter) throw new Error(`${c.platform} adapter not registered`);
        const detail = await withTimeout(adapter.getItemDetail(c.productNo), READ_TIMEOUT_MS);
        if (!detail) throw new Error('item not found');
        stored = { ...summarizeOptionStock(detail.options), checkedAt: new Date().toISOString(), platform: c.platform, productNo: c.productNo, error: null };
        result.read += 1;
        if (stored.total > 1 && stored.soldOut > 0 && !stored.allSoldOut) result.partialSoldOut += 1;
      } catch (err) {
        const msg = describeSourceError(err).slice(0, 200);
        stored = { total: 0, soldOut: 0, soldOutNames: [], allSoldOut: false, checkedAt: new Date().toISOString(), platform: c.platform, productNo: c.productNo, error: msg };
        result.failed += 1;
        pushError(`[${c.platform}] ${c.productNo}: ${msg}`);
      }
      result.byPlatform[c.platform] = (result.byPlatform[c.platform] ?? 0) + 1;

      try {
        await prisma.inventorySnapshot.update({
          where: { id: c.snapshotId },
          data: { optionStock: stored as unknown as object },
        });
      } catch (err) {
        pushError(`[db] ${c.productNo}: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  result.leftForTomorrow = queue.length - (result.read + result.failed);
  result.durationMs = Date.now() - startedAt;
  return result;
}
