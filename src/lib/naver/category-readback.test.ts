// npx tsx src/lib/naver/category-readback.test.ts
import assert from 'node:assert/strict';
import { readBackCategory, CATEGORY_DIFFERS, CATEGORY_UNCHECKED } from './category-readback';

const stored = (code?: string) => async () => ({ originProduct: { leafCategoryId: code } });

async function main() {
  assert.equal(await readBackCategory('1', '50000001', stored('50000001')), null);
  assert.equal(await readBackCategory('1', '50000001', stored('50000002')), CATEGORY_DIFFERS);
  assert.equal(await readBackCategory('1', '50000001', stored(undefined)), CATEGORY_UNCHECKED);
  assert.equal(await readBackCategory('1', '50000001', async () => { throw new Error('x'); }), CATEGORY_UNCHECKED);
  console.log('category-readback: all passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
