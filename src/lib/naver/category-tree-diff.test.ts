// src/lib/naver/category-tree-diff.test.ts
// No test framework, no DB, no network: npx tsx src/lib/naver/category-tree-diff.test.ts

import assert from 'node:assert/strict';
import { buildCategoryAlert, diffCategoryTree } from './category-tree-diff';

const entry = (code: string, d1: string, d2: string) => ({ code, d1, d2, d3: '', d4: '', fullPath: `${d1} > ${d2}` });
const local = [entry('1', '가', '그대로'), entry('2', '가', '옛이름'), entry('3', '가', '없어질것'), entry('4', '가', '중간노드될것')];
const live = [
  { id: '1', wholeCategoryName: '가>그대로', last: true },
  { id: '2', wholeCategoryName: '가>새이름', last: true },
  { id: '4', wholeCategoryName: '가>중간노드될것', last: false },
  { id: '5', wholeCategoryName: '가>신규', last: true },
];

const diff = diffCategoryTree(live, local);
assert.deepEqual(diff.changes.map((c) => [c.code, c.kind]), [['2', 'renamed'], ['3', 'removed'], ['4', 'removed']]);
assert.deepEqual(diff.added, ['5']);

// no product on a changed code -> nothing to send
assert.equal(buildCategoryAlert(diff, new Map([['1', 7]])), null);

const msg = buildCategoryAlert(diff, new Map([['2', 3], ['3', 1]]))!;
assert.ok(msg.includes('내 상품 4개'));
assert.ok(msg.includes('이름 바뀜: 가>옛이름 → 가>새이름 (상품 3개)'));
assert.ok(msg.includes('없어짐: 가>없어질것 (상품 1개)'));
assert.ok(!msg.includes('중간노드될것'));

console.log('category-tree-diff: all passed');
