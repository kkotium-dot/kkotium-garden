// scripts/fetch-naver-categories.ts
// Read-only: GET /v1/categories -> naver_api_categories_<YYYYMMDD_HHMMSS>.json,
// the input of scripts/gen-naver-categories.py.
//
//   ENV_DIR=<repo root with .env.local> npx tsx scripts/fetch-naver-categories.ts <outDir>

import { loadEnvConfig } from '@next/env';
import { writeFileSync } from 'fs';
import { join } from 'path';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

async function main() {
  const outDir = process.argv[2] || '.';
  const { naverRequest } = await import('../src/lib/naver/api-client');
  const tree = await naverRequest('GET', '/v1/categories');
  if (!Array.isArray(tree) || tree.length === 0) throw new Error('empty category tree response');
  const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_');
  const file = join(outDir, `naver_api_categories_${stamp}.json`);
  writeFileSync(file, JSON.stringify(tree), 'utf-8');
  console.log(`${tree.length} nodes -> ${file}`);
}

main().catch((e) => {
  console.error('[fetch-naver-categories] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
