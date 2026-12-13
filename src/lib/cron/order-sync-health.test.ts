import assert from 'node:assert/strict';
import { orderSyncHealth, type OrderSyncRun } from './order-sync-health';

const now = new Date('2026-12-13T12:00:00Z');
const run = (hAgo: number, ms: number, outcome = 'ok'): OrderSyncRun => ({ receivedAt: new Date(now.getTime() - hAgo * 3600e3), outcome, durationMs: ms, errorMessage: null });
const normal = [run(1, 4000), ...Array.from({ length: 10 }, (_, i) => run(24 * (i + 1), 4000 + i * 100))];

assert.equal(orderSyncHealth(normal, 3, now).warn, false);
// Outlier alone (orders still arriving) is not a warning.
assert.equal(orderSyncHealth([run(1, 400), ...normal.slice(1)], 2, now).warn, false);
// Outlier + no new orders = quiet failure.
assert.deepEqual(orderSyncHealth([run(1, 400), ...normal.slice(1)], 0, now).reasons, ['durationOutlier', 'noNewOrders']);
// Stated failure.
assert.ok(orderSyncHealth([run(1, 4000, 'error_upstream_500'), ...normal.slice(1)], 5, now).reasons.includes('failed'));
// Not run for 2 days.
assert.ok(orderSyncHealth(normal.map((r) => ({ ...r, receivedAt: new Date(r.receivedAt.getTime() - 48 * 3600e3) })), 5, now).reasons.includes('stale'));
// Production pattern: steady ~40 ms 'ok' runs and no new orders.
const fast = Array.from({ length: 8 }, (_, i) => run(1 + 24 * i, 40 + i));
assert.deepEqual(orderSyncHealth(fast, 0, now).reasons, ['tooFast', 'noNewOrders']);
assert.equal(orderSyncHealth(fast, 1, now).warn, false);
console.log('order-sync-health: all checks passed');
