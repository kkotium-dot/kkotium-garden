// CATCHUP (2026-12-22): what the Mac's catch-up call should do now. Pure: the
// route passes the recent cron_invocation_log rows. One job per call, so each
// stays inside the 60s function limit; the next tick (15 min) takes the next.

export interface CronRun { path: string; outcome: string | null; receivedAt: Date }

export type CatchupPlan =
  | { job: 'inventory' }
  | { job: 'orders'; hours: number }
  | { job: 'idle'; outcome: 'idle' | 'idle_proxy_down' };

const CATCHUP = '/api/cron/catchup';
const ORDER_CRON = '/api/cron/order-sync';
const INVENTORY_CRONS = ['/api/cron/inventory-sync', '/api/cron/stock-alert-pm'];
const H = 3_600_000;
// The scheduled runs are at most ~15h apart.
const STALE_MS = 16 * H;
const INVENTORY_RETRY_MS = 2 * H;
const RUNNING_MS = 10 * 60_000; // a cron this recent may still be running
const MIN_ORDER_HOURS = 48;
const MAX_ORDER_HOURS = 14 * 24; // longer gaps need a manual backfill

/** proxyOk: the Mac reached its own proxy; only order sync needs it. */
export function planCatchup(runs: CronRun[], proxyOk: boolean, now: Date = new Date()): CatchupPlan {
  const t = now.getTime();
  const newest = runs.slice().sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());
  const age = (r: CronRun | undefined) => (r ? t - r.receivedAt.getTime() : Infinity);

  const invOk = newest.find((r) =>
    (INVENTORY_CRONS.includes(r.path) && (r.outcome === 'ok' || r.outcome === 'partial'))
    || (r.path === CATCHUP && (r.outcome === 'inv=ok' || r.outcome === 'inv=partial')));
  const invTried = newest.find((r) => r.path === CATCHUP && r.outcome?.startsWith('inv='));
  const invRunning = newest.some((r) => INVENTORY_CRONS.includes(r.path) && !r.outcome && age(r) < RUNNING_MS);
  if (age(invOk) > STALE_MS && age(invTried) > INVENTORY_RETRY_MS && !invRunning) return { job: 'inventory' };

  const orderRuns = newest.filter((r) =>
    r.path === ORDER_CRON ? r.outcome !== null || age(r) >= RUNNING_MS
      : r.path === CATCHUP && !!r.outcome?.startsWith('orders='));
  const succeeded = (r: CronRun) => r.outcome === 'ok' || r.outcome === 'ok_zero' || r.outcome === 'orders=ok';
  const orderOk = orderRuns.find(succeeded);
  const lastFailed = !!orderRuns[0] && !succeeded(orderRuns[0]);
  if (lastFailed || age(orderOk) > STALE_MS) {
    if (!proxyOk) return { job: 'idle', outcome: 'idle_proxy_down' };
    const hours = orderOk ? Math.ceil(age(orderOk) / H) + 2 : MAX_ORDER_HOURS;
    return { job: 'orders', hours: Math.min(MAX_ORDER_HOURS, Math.max(MIN_ORDER_HOURS, hours)) };
  }
  return { job: 'idle', outcome: 'idle' };
}
