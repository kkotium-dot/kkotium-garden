// Run: `npx tsx src/lib/naver/order-alerts.test.ts`. The sender is a fake.
import assert from 'node:assert/strict';
import {
  newlyPaid, sendSupplyCutOrderAlerts, alertSyncFailure, SYNC_ALERT_MARK,
  type PaidOrderLine, type SyncRun,
} from './order-alerts';

const sent: Record<string, unknown>[] = [];
const send = async (e: Record<string, unknown>) => { sent.push(e); return { ok: true }; };
const line = (id: string, originNo: string, orderId = 'O1'): PaidOrderLine => ({
  id, orderId, originNo, productName: 'p', paidAt: new Date('2026-12-23T01:00:00Z'), shipDueAt: new Date('2026-12-24T14:59:59Z'),
});
const cut = async (nos: string[]) => new Map(nos.filter((n) => n === 'gone').map((n) => [n, { name: '스타킹', sku: 'NAVER-1' }]));
const run = (hoursAgo: number, outcome: string, errorMessage: string | null = null): SyncRun =>
  ({ receivedAt: new Date(Date.now() - hoursAgo * 3_600_000), outcome, errorMessage });

async function main() {
  // New paid order: one message, with KST times.
  assert.equal(await sendSupplyCutOrderAlerts(newlyPaid([line('a', 'gone')], new Map()), cut, send), 1);
  assert.equal(sent.length, 1);
  assert.match(String(sent[0].description), /NAVER-1[\s\S]*2026-12-23 10:00 \(KST\)[\s\S]*2026-12-24 23:59 \(KST\)/);
  // Same order read again: nothing.
  assert.equal(await sendSupplyCutOrderAlerts(newlyPaid([line('a', 'gone')], new Map([['a', 'PAID']])), cut, send), 0);
  // Supply available: nothing.
  assert.equal(await sendSupplyCutOrderAlerts([line('b', 'fine')], cut, send), 0);
  assert.equal(sent.length, 1);
  // Two lines of one order: one message.
  assert.equal(await sendSupplyCutOrderAlerts([line('c', 'gone'), line('d', 'gone')], cut, send), 1);
  // A broken sender or lookup never throws.
  assert.equal(await sendSupplyCutOrderAlerts([line('e', 'gone')], cut, async () => { throw new Error('x'); }), 0);
  assert.equal(await sendSupplyCutOrderAlerts([line('e', 'gone')], async () => { throw new Error('x'); }, send), 0);

  sent.length = 0;
  const fail = (previous: SyncRun[]) =>
    alertSyncFailure('error_upstream_unavailable', async () => ({ previous, lastSuccessAt: null }), send);
  // First failure after a recent success: quiet.
  assert.equal(await fail([run(10, 'ok_zero')]), false);
  // Consecutive failure: one alert.
  assert.equal(await fail([run(10, 'error_upstream_unavailable'), run(20, 'ok')]), true);
  // No success for 14h: alert.
  assert.equal(await fail([run(15, 'ok')]), true);
  // Failed again within 12h of an alert: quiet. After 12h: again.
  assert.equal(await fail([run(10, 'error_timeout', `why${SYNC_ALERT_MARK}`)]), false);
  assert.equal(await fail([run(13, 'error_timeout', `why${SYNC_ALERT_MARK}`)]), true);
  // A catchup success counts as a read.
  assert.equal(await fail([run(1, 'orders=ok'), run(10, 'error_timeout')]), false);
  // A successful run never alerts.
  assert.equal(await alertSyncFailure('ok', async () => ({ previous: [], lastSuccessAt: null }), send), false);
  assert.equal(sent.length, 3);
  console.log('order-alerts: all checks passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
