// Design 4: a weak or split category answer selects nothing; a category the
// operator picked is saved as 'manual'. In-memory fakes: no DB, no AI calls.
// Run: npx tsx src/lib/naver/category-confirm-gate.test.ts
import assert from 'node:assert/strict';
import { NAVER_CATEGORIES_FULL } from './naver-categories-full';

const [a, b] = (() => {
  const first = NAVER_CATEGORIES_FULL.find((c) => c.d3 && !c.d4)!;
  const other = NAVER_CATEGORIES_FULL.find((c) => c.d1 === first.d1 && c.d3 && c.d3 !== first.d3)!;
  return [first, other];
})();
const answer = (c: typeof a) => JSON.stringify([{ d1: c.d1, d2: c.d2, d3: c.d3 }]);

let matches: unknown[] = [];
let groq: string | Error = '';
let gemini = '';
const saved: Array<{ kind: string; source: string; d3: string }> = [];
let tags: string[] = [];

function fake(id: string, exports: object) {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports } as any;
}

fake('@/lib/prisma', {
  prisma: {
    product: {
      findUnique: async () => ({ internalTags: tags }),
      update: async ({ data }: any) => { tags = data.internalTags; },
    },
  },
});
fake('@/lib/dome-category-cache', {
  getCachedMapping: async () => null,
  saveMapping: async (m: any) => { saved.push({ kind: m.kind, source: m.source, d3: m.d3 }); },
  nameHashKey: (n: string) => n.trim(),
});
fake('@/lib/naver/category-deterministic-matcher', { matchDeterministicCategories: () => matches });
fake('@/lib/ai/groq', { callGroq: async () => { if (groq instanceof Error) throw groq; return groq; } });
fake('@/lib/ai/gemini', { callGemini: async () => gemini, hasGeminiKey: () => true });
fake('@/lib/naver/category-page-validator', { validatePageCategory: async () => ({ error: 'off', dominant: null }) });
fake('@/lib/naver/category-trend-cache', { getCachedTrend: async () => null, buildD1Key: (d: string) => d });

async function suggest() {
  const { POST } = require('@/app/api/category/suggest/route');
  saved.length = 0;
  tags = [];
  const res = await POST(new Request('http://t', { method: 'POST', body: JSON.stringify({ productName: 'x', productId: 'p1' }) }));
  return res.json();
}

async function main() {
  console.log = () => {};
  console.warn = () => {};
  const weak = [{ d1: a.d1, d2: a.d2, d3: a.d3, tier: 2, score: 5 }];

  matches = [{ ...weak[0], tier: 1, score: 90 }];
  let r = await suggest();
  assert.equal(r.needsConfirmation, false);
  assert.equal(r.suggestions[0].d3, a.d3);

  // Weak matcher, both engines on the same d1·d2·d3.
  matches = weak; groq = answer(a); gemini = answer(a);
  r = await suggest();
  assert.equal(r.needsConfirmation, false);
  assert.deepEqual(saved.map((s) => s.source), ['ai']);

  // Same d1, different d3: split.
  groq = answer(a); gemini = answer(b);
  r = await suggest();
  assert.equal(r.needsConfirmation, true);
  assert.deepEqual(r.suggestions, []);
  assert.ok(r.candidates.length > 0);
  assert.deepEqual(saved, []);
  assert.deepEqual(tags, ['category_confirm_needed']);

  // Weak matcher, no usable AI answer.
  groq = new Error('down'); gemini = '[]';
  r = await suggest();
  assert.equal(r.needsConfirmation, true);
  assert.deepEqual(r.suggestions, []);

  const { rememberOperatorCategory } = require('./category-operator-confirm');
  saved.length = 0;
  tags = ['category_confirm_needed', 'keep'];
  await rememberOperatorCategory({ productId: 'p1', productName: 'x', naverCategoryCode: a.code, domeCategoryCode: '01_02' });
  assert.deepEqual(saved.map((s) => `${s.kind}:${s.source}`), ['name_hash:manual', 'dome_code:manual']);
  assert.deepEqual(tags, ['keep']);

  saved.length = 0;
  await rememberOperatorCategory({ productId: 'p1', productName: 'x', naverCategoryCode: 'nope' });
  assert.deepEqual(saved, []);

  process.stdout.write('category confirm gate: ok\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
