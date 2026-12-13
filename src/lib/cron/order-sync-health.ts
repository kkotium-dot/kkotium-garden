// src/lib/cron/order-sync-health.ts
// PAR-3 (ORDER-SYNC-SILENT, #424): pure verdict for the order-sync cron.
// Warn when the latest run failed, when it has not run for 36 h, or when its
// duration is an outlier against the recent median AND no new order arrived
// in the last 72 h (a quiet failure that still logs 'ok').

export interface OrderSyncRun { receivedAt: Date; outcome: string | null; durationMs: number | null; errorMessage: string | null }

export interface OrderSyncHealth {
  warn: boolean;
  reasons: Array<'failed' | 'stale' | 'durationOutlier' | 'tooFast' | 'noNewOrders'>;
  latest: { at: string; outcome: string | null; durationMs: number | null; error: string | null } | null;
  medianMs: number | null;
  recentOrders: number;
}

const STALE_MS = 36 * 3600 * 1000;
// A real sync makes at least one Naver round trip (token + query): far above this.
// Production logged 39-46 ms 'ok' runs for days, so a median alone misses it.
const TOO_FAST_MS = 300;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** runs: newest first. recentOrders: orders created in the last 72 h. */
export function orderSyncHealth(runs: OrderSyncRun[], recentOrders: number, now: Date = new Date()): OrderSyncHealth {
  const latest = runs[0] ?? null;
  const reasons: OrderSyncHealth['reasons'] = [];
  const prev = runs.slice(1, 21).map((r) => r.durationMs).filter((d): d is number => typeof d === 'number' && d > 0);
  const med = prev.length >= 5 ? median(prev) : null;
  if (!latest || now.getTime() - latest.receivedAt.getTime() > STALE_MS) reasons.push('stale');
  if (latest && latest.outcome && (latest.outcome.startsWith('error') || latest.outcome.startsWith('http_'))) reasons.push('failed');
  const outlier = !!(latest && med && typeof latest.durationMs === 'number' && (latest.durationMs > med * 3 || latest.durationMs < med / 3));
  const tooFast = !!(latest && typeof latest.durationMs === 'number' && latest.durationMs < TOO_FAST_MS);
  if (recentOrders === 0 && (outlier || tooFast)) reasons.push(outlier ? 'durationOutlier' : 'tooFast', 'noNewOrders');
  return {
    warn: reasons.length > 0,
    reasons,
    latest: latest ? { at: latest.receivedAt.toISOString(), outcome: latest.outcome, durationMs: latest.durationMs, error: latest.errorMessage } : null,
    medianMs: med,
    recentOrders,
  };
}
