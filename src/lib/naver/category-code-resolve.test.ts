// npx tsx src/lib/naver/category-code-resolve.test.ts
import assert from 'node:assert/strict';
import { NAVER_CATEGORIES_FULL } from './naver-categories-full';
import { resolveNaverCategoryCode } from './category-code-resolve';

const c = NAVER_CATEGORIES_FULL.find((x) => x.d4)!;
const mapping = { d1: c.d1, d2: c.d2, d3: c.d3, d4: c.d4, source: 'manual' };

assert.equal(resolveNaverCategoryCode(c.code, null), c.code, 'a Naver code stays');
assert.equal(resolveNaverCategoryCode('12_08_04_12_00', null), '', 'a supplier code is not stored');
assert.equal(resolveNaverCategoryCode('12_08_04_12_00', mapping), c.code, 'trusted mapping converts it');
assert.equal(resolveNaverCategoryCode('12_08_04_12_00', { ...mapping, source: 'deterministic' }), '');
assert.equal(resolveNaverCategoryCode(undefined, null), '');
console.log('category-code-resolve: all passed');
