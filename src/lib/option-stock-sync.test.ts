// option-stock-sync rotation tests. Run: `npx tsx src/lib/option-stock-sync.test.ts`.
import assert from 'node:assert/strict';
import { planOptionStockQueue, parseStoredOptionStock, type QueueCandidate, type StoredOptionStock } from './option-stock-sync';

const NOW = Date.parse('2026-12-12T18:30:00Z');
const H = 3_600_000;
const read = (code: string, hoursAgo: number, total: number, error: string | null = null): StoredOptionStock => ({
  total, soldOut: 0, soldOutNames: [], allSoldOut: false,
  checkedAt: new Date(NOW - hoursAgo * H).toISOString(), platform: 'DMM', productNo: code, error,
});
const c = (id: string, code: string, last: StoredOptionStock | null): QueueCandidate => ({ productId: id, snapshotId: `s-${id}`, platform: 'DMM', productNo: code, last });

const order = planOptionStockQueue([
  c('multiOld', '1', read('1', 72, 3)),
  c('fresh', '2', read('2', 5, 4)),           // read 5h ago -> skip
  c('never', '3', null),                       // tier 0
  c('multiNew', '4', read('4', 30, 2)),
  c('singleRecent', '5', read('5', 48, 1)),    // 0-1 option within 7 days -> skip
  c('singleOld', '6', read('6', 24 * 8, 0)),   // tier 2
  c('failed', '7', read('7', 26, 0, 'timeout')), // tier 1 (oldest-first with multi)
  c('switched', '8', read('9', 2, 5)),         // tracked code changed -> tier 0
], NOW).map((x) => x.productId);

assert.deepEqual(order, ['never', 'switched', 'multiOld', 'multiNew', 'failed', 'singleOld']);

assert.equal(parseStoredOptionStock(null), null);
assert.equal(parseStoredOptionStock({ total: 2 }), null);
const p = parseStoredOptionStock({ total: 3, soldOut: 1, soldOutNames: ['A'], allSoldOut: false, checkedAt: 'x', platform: 'OWC', productNo: 'WFIW2PG' });
assert.equal(p?.error, null);
assert.equal(p?.soldOutNames[0], 'A');
console.log('option-stock-sync: all checks passed');
