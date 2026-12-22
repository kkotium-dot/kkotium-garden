// npx tsx src/lib/cron/poll-budget.test.ts
import assert from 'node:assert/strict';
import { orderStalestFirst, runBatchesUntil } from './poll-budget';

async function main() {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const last = new Map([['a', new Date(2000)], ['b', new Date(1000)]]);
  assert.deepEqual(orderStalestFirst(items, last).map((x) => x.id), ['c', 'b', 'a']);

  // Fake clock: each batch takes 10. Deadline 25 -> two batches fit, the third does not.
  let t = 0;
  const done: number[] = [];
  const left = await runBatchesUntil([1, 2, 3, 4, 5], 2, 25, async (b) => { done.push(...b); t += 10; }, () => t);
  assert.deepEqual(done, [1, 2, 3, 4]);
  assert.deepEqual(left, [5]);

  // Enough time -> nothing left. Deadline already passed -> nothing runs.
  t = 0;
  assert.deepEqual(await runBatchesUntil([1, 2], 2, 100, async () => { t += 1; }, () => t), []);
  assert.deepEqual(await runBatchesUntil([1, 2], 2, 0, async () => { throw new Error('ran'); }, () => 5), [1, 2]);
  console.log('poll-budget: ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
