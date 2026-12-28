// npx tsx src/lib/naver/category-mapping-trust.test.ts
import assert from 'node:assert/strict';
import { isTrustedMappingSource, sameTriple } from './category-mapping-trust';

for (const source of ['ai', 'manual']) assert.equal(isTrustedMappingSource(source), true, source);
for (const source of ['deterministic', 'fallback', 'unresolved', 'void_deterministic', 'void_fallback']) {
  assert.equal(isTrustedMappingSource(source), false, source);
}

const a = { d1: '생활/건강', d2: '주방용품', d3: '보관/밀폐용기' };
assert.equal(sameTriple(a, { ...a }), true);
assert.equal(sameTriple(a, { ...a, d3: '식기' }), false, 'same d1 is not agreement');
assert.equal(sameTriple({ ...a, d3: '' }, { ...a, d3: '' }), false, 'an answer without d3 is not an answer');
assert.equal(sameTriple(null, a), false);
console.log('category-mapping-trust: all passed');
