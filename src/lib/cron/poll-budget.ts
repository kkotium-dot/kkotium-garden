// POLL-BUDGET (2026-12-22): the inventory poll must end before maxDuration.
// Products are handled oldest-check first, in small batches; a batch that would
// not fit before the deadline is left alone. Those products get no new snapshot,
// so they are the oldest ones in the next run and go first. No cursor to store.

/** Never-checked first, then the oldest last check. Stable for ties. */
export function orderStalestFirst<T extends { id: string }>(items: T[], lastCheckedAt: Map<string, Date>): T[] {
  return items.slice().sort(
    (a, b) => (lastCheckedAt.get(a.id)?.getTime() ?? 0) - (lastCheckedAt.get(b.id)?.getTime() ?? 0),
  );
}

/**
 * Run `fn` over `items` in batches of `size` until `deadline` (epoch ms). A batch
 * starts only if the slowest batch so far still fits. Returns the items not run.
 */
export async function runBatchesUntil<T>(
  items: T[],
  size: number,
  deadline: number,
  fn: (batch: T[]) => Promise<void>,
  now: () => number = Date.now,
): Promise<T[]> {
  let slowest = 0;
  for (let i = 0; i < items.length; i += size) {
    const start = now();
    if (start + slowest >= deadline) return items.slice(i);
    await fn(items.slice(i, i + size));
    slowest = Math.max(slowest, now() - start);
  }
  return [];
}

/** cron_invocation_log headers for a run that left something for later. */
export function partialHeaders(r: { deferredProducts: number; unreadKeys: number; snapshotsSaved: number }): Record<string, string> {
  if (r.deferredProducts === 0 && r.unreadKeys === 0) return {};
  const why = `saved ${r.snapshotsSaved}, deferred ${r.deferredProducts} products, unread ${r.unreadKeys} supplier keys`;
  return { 'x-cron-outcome': 'partial', 'x-cron-error': encodeURIComponent(why) };
}
