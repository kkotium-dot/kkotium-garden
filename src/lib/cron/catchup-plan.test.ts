// npx tsx src/lib/cron/catchup-plan.test.ts
import assert from 'node:assert/strict';
import { planCatchup, type CronRun } from './catchup-plan';

const now = new Date('2026-12-23T03:00:00Z');
const run = (path: string, outcome: string | null, hoursAgo: number): CronRun =>
  ({ path: `/api/cron/${path}`, outcome, receivedAt: new Date(now.getTime() - hoursAgo * 3_600_000) });
const fresh = [run('inventory-sync', 'partial', 2), run('order-sync', 'ok_zero', 1)];

assert.deepEqual(planCatchup(fresh, true, now), { job: 'idle', outcome: 'idle' });
// Inventory goes first, and does not need the proxy.
assert.deepEqual(planCatchup([run('inventory-sync', 'ok', 20)], false, now), { job: 'inventory' });
// A catch-up attempt an hour ago: do not hammer; move on to orders.
assert.equal(planCatchup([run('catchup', 'inv=error', 1)], true, now).job, 'orders');
// Latest order run failed -> retry with the gap since the last success.
const failed = [run('inventory-sync', 'ok', 2), run('order-sync', 'error_upstream_unavailable', 1), run('order-sync', 'ok', 60)];
assert.deepEqual(planCatchup(failed, true, now), { job: 'orders', hours: 62 });
assert.deepEqual(planCatchup(failed, false, now), { job: 'idle', outcome: 'idle_proxy_down' });
// A later catch-up success clears it.
assert.equal(planCatchup([...failed, run('catchup', 'orders=ok', 0.5)], true, now).job, 'idle');
// Never succeeded / very long gap -> 14 days at most.
assert.deepEqual(planCatchup([run('inventory-sync', 'ok', 1)], true, now), { job: 'orders', hours: 336 });
// An order cron still running (no outcome yet) is not a failure.
assert.equal(planCatchup([...fresh, run('order-sync', null, 0.05)], true, now).job, 'idle');
console.log('catchup-plan: ok');
