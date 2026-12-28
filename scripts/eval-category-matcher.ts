// scripts/eval-category-matcher.ts
// CAT-B test list: top pick of the deterministic matcher, before vs after.
// Read-only (DB findMany). No Naver call, no AI call.
//
//   ENV_DIR=<repo root> npx tsx scripts/eval-category-matcher.ts --save    backups/category-base.json.backup
//   ENV_DIR=<repo root> npx tsx scripts/eval-category-matcher.ts --compare backups/category-base.json.backup
//
// Two sets:
//   1) scripts/fixtures/category-failing-names.json — `answer` only when a
//      person confirmed it; without one, `forbidden` (a path prefix) is wrong.
//   2) published products — the baseline is the stored category, not a verified
//      answer. A pick that used to equal it and no longer does counts as newly
//      wrong. Read at run time; the list is never committed.
// Exit 1 on --compare when anything is newly wrong.

import { loadEnvConfig } from '@next/env';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

type Item = { key: string; name: string; top: string; wrong: boolean; sure?: boolean };

async function main() {
  const [mode, file] = process.argv.slice(2);
  const { prisma } = await import('../src/lib/prisma');
  const { matchDeterministicCategories } = await import('../src/lib/naver/category-deterministic-matcher');
  const { isDeterministicLowConfidence } = await import('../src/lib/naver/category-ai-suggest');
  const sureOf = (name: string) => !isDeterministicLowConfidence(matchDeterministicCategories(name));
  const { NAVER_CATEGORIES_FULL } = await import('../src/lib/naver/naver-categories-full');
  const join4 = (c: { d1: string; d2: string; d3: string; d4?: string }) => [c.d1, c.d2, c.d3, c.d4].filter(Boolean).join('>');
  const byCode = new Map(NAVER_CATEGORIES_FULL.map((c) => [c.code, join4(c)]));
  const topOf = (name: string) => {
    const t = matchDeterministicCategories(name)[0];
    return t ? join4(t) : '';
  };

  const fixture: Array<{ id: string; name: string; forbidden: string; answer: string | null }> = JSON.parse(
    readFileSync(join(process.cwd(), 'scripts/fixtures/category-failing-names.json'), 'utf-8'),
  );
  const failing: Item[] = fixture.map((f) => {
    const top = topOf(f.name);
    // an empty pick is "no suggestion", not a wrong one
    const wrong = !!top && (f.answer ? top !== f.answer : top.startsWith(f.forbidden));
    return { key: f.id, name: f.name, top, wrong, sure: !!top && sureOf(f.name) };
  });

  const products = await prisma.product.findMany({
    where: { naverProductId: { not: null } },
    select: { name: true, naverProductId: true, naverCategoryCode: true },
    orderBy: { naverProductId: 'asc' },
  });
  const published: Item[] = products.map((p) => {
    const top = topOf(p.name);
    return { key: p.naverProductId!, name: p.name, top, wrong: !!top && top !== byCode.get(p.naverCategoryCode), sure: !!top && sureOf(p.name) };
  });
  await prisma.$disconnect();

  const count = (xs: Item[]) => ({
    total: xs.length,
    wrong: xs.filter((x) => x.wrong).length,
    noSuggestion: xs.filter((x) => !x.top).length,
    // wrong and not flagged low-confidence: the pick a screen would trust
    confidentWrong: xs.filter((x) => x.wrong && x.sure).length,
  });
  console.log('failing names', count(failing));
  for (const x of failing) console.log(`  ${x.wrong ? 'X' : ' '} ${x.key}: ${x.top || '(none)'}`);
  console.log('published vs stored category', count(published));

  if (mode === '--save' && file) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ failing, published }), 'utf-8');
    console.log(`saved ${file}`);
    return;
  }
  if (mode === '--compare' && file) {
    const base: { failing: Item[]; published: Item[] } = JSON.parse(readFileSync(file, 'utf-8'));
    let newlyWrong = 0;
    for (const [label, before, after] of [['failing', base.failing, failing], ['published', base.published, published]] as const) {
      const old = new Map(before.map((x) => [x.key, x]));
      const changed = after.filter((x) => old.has(x.key) && old.get(x.key)!.top !== x.top);
      const worse = after.filter((x) => x.wrong && old.has(x.key) && !old.get(x.key)!.wrong);
      // was right (same as answer/stored), now silent: lost, counted too
      const lost = label === 'published'
        ? changed.filter((x) => !x.top && !old.get(x.key)!.wrong && old.get(x.key)!.top)
        : [];
      newlyWrong += worse.length + lost.length;
      console.log(`\n[${label}] wrong ${before.filter((x) => x.wrong).length} -> ${after.filter((x) => x.wrong).length}, changed ${changed.length}, newly wrong ${worse.length}, right -> none ${lost.length}`);
      for (const x of [...worse, ...lost]) console.log(`  NEW ${x.name}: ${old.get(x.key)!.top} -> ${x.top || '(none)'}`);
      console.log('  changed picks (check by eye where there is no confirmed answer):');
      for (const x of changed) console.log(`    ${x.name}: ${old.get(x.key)!.top || '(none)'} -> ${x.top || '(none)'}`);
    }
    if (newlyWrong > 0) process.exit(1);
  }
}

main().catch((e) => {
  console.error('[eval-category-matcher] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
