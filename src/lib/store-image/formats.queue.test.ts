// Run: npx tsx src/lib/store-image/formats.queue.test.ts
import assert from 'node:assert/strict';
import { queueRows, type StoreImageProduct } from './formats';

const text = { name: 'N', nextName: 'NEXT', price: 'P' };
const item = (name: string, salePrice: number): StoreImageProduct => ({
  id: name, name, salePrice, imageUrl: 'https://example.com/a.jpg', createdAt: '2026-12-28T00:00:00.000Z',
});

const one = queueRows([item('A', 12900)], text);
assert.deepEqual(one.map((r) => r.number), ['01', '02', '03']);
assert.deepEqual(one.map((r) => r.name), ['A', 'NEXT', 'NEXT']);
assert.deepEqual(one.map((r) => r.price), ['12,900원', 'P', 'P']);

const gaps = queueRows([item('  ', 0), item('B', NaN), item('C', 100), item('D', 200)], text);
assert.deepEqual(gaps.map((r) => r.name), ['N', 'B', 'C']);
assert.deepEqual(gaps.map((r) => r.priceMissing), [true, true, false]);

console.log('queue rows: ok');
