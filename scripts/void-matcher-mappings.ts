// CAT-C: mark matcher-only rows in category_mappings (no delete). The app
// already ignores them when reading; this only makes that visible in the data.
//
//   ENV_DIR=<repo root> npx tsx scripts/void-matcher-mappings.ts           # dry run
//   ENV_DIR=<repo root> npx tsx scripts/void-matcher-mappings.ts --apply   # operator approval first
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

const MARKS = { deterministic: 'void_deterministic', fallback: 'void_fallback' } as const;

async function main() {
  const { prisma } = await import('../src/lib/prisma');
  const apply = process.argv.includes('--apply');
  console.log(`mode: ${apply ? 'APPLY' : 'DRY-RUN'}`);
  for (const [from, to] of Object.entries(MARKS)) {
    const count = apply
      ? (await prisma.categoryMapping.updateMany({ where: { source: from }, data: { source: to } })).count
      : await prisma.categoryMapping.count({ where: { source: from } });
    console.log(`  ${from} -> ${to}: ${count}`);
  }
  const rest = await prisma.categoryMapping.groupBy({ by: ['source'], _count: true });
  console.log('rows by source', rest.map((r) => `${r.source}=${r._count}`).join(' '));
  if (!apply) console.log('no writes made');
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('[void-matcher-mappings] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
