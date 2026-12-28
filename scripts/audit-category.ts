// scripts/audit-category.ts
// ============================================================================
// CAT-ROOT (2026-12-27) — READ-ONLY category audit.
//   1) Product.naverCategoryCode vs the category Naver holds for each published
//      product (POST /v1/products/search — a read; GET origin-product only for
//      mismatches and for products the search does not return).
//   2) Live Naver category tree (GET /v1/categories) vs naver-categories-full.ts.
// No writes: DB is findMany only, and a fetch guard rejects every Naver call
// other than GET, the OAuth token and the product search.
//
//   ENV_DIR=<repo root with .env.local> npx tsx scripts/audit-category.ts [outDir]
// ============================================================================

import { loadEnvConfig } from '@next/env';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

const SEARCH_PATH = '/v1/products/search';

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: any, init?: RequestInit) => {
  const url = String(input?.url ?? input);
  const method = (init?.method ?? 'GET').toUpperCase();
  const proxyUrl = process.env.NAVER_PROXY_URL;
  if (proxyUrl && url.startsWith(proxyUrl)) {
    const b = JSON.parse(String(init?.body ?? '{}'));
    const ok = b.action === 'token' || b.method === 'GET' || (b.method === 'POST' && b.path === SEARCH_PATH);
    if (!ok) throw new Error(`blocked by read-only guard: ${b.method} ${b.path}`);
  } else if (url.includes('api.commerce.naver.com')) {
    const ok = method === 'GET' || (method === 'POST' && (url.endsWith('/oauth2/token') || url.endsWith(SEARCH_PATH)));
    if (!ok) throw new Error(`blocked by read-only guard: ${method} ${url}`);
  }
  return realFetch(input, init);
}) as typeof fetch;

const csv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const norm = (path: string) => path.split('>').map((s) => s.trim()).filter(Boolean).join('>');

async function main() {
  const outDir = process.argv[2] || join(process.cwd(), 'docs', 'design', 'data');
  mkdirSync(outDir, { recursive: true });

  const { prisma } = await import('../src/lib/prisma');
  const { naverRequest, getProduct } = await import('../src/lib/naver/api-client');
  const { NAVER_CATEGORIES_FULL, CATEGORY_MASTER_GENERATED_AT } = await import('../src/lib/naver/naver-categories-full');

  // ── live tree ──
  const tree: Array<{ id: string; wholeCategoryName: string; last: boolean }> = await naverRequest('GET', '/v1/categories');
  if (!Array.isArray(tree) || tree.length === 0) throw new Error('empty category tree response');
  const liveAll = new Map(tree.map((c) => [String(c.id), c]));
  const livePath = (code: string) => (liveAll.has(code) ? norm(liveAll.get(code)!.wholeCategoryName) : '');

  const local = new Map(
    NAVER_CATEGORIES_FULL.map((c) => [c.code, norm([c.d1, c.d2, c.d3, c.d4].join('>'))]),
  );
  const ourPath = (code: string) => local.get(code) ?? '';

  // ── usage of codes ──
  const all = await prisma.product.findMany({
    select: { id: true, name: true, naverProductId: true, channelProductNo: true, naverCategoryCode: true },
    orderBy: { createdAt: 'asc' },
  });
  const mappings = await prisma.categoryMapping.findMany({ select: { naverCategoryCode: true, source: true } });
  const usedBy = (rows: Array<{ naverCategoryCode: string | null }>) => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.naverCategoryCode) m.set(r.naverCategoryCode, (m.get(r.naverCategoryCode) ?? 0) + 1);
    return m;
  };
  const productUse = usedBy(all);
  const mappingUse = usedBy(mappings);

  // ── tree diff (leaf level: the local master holds leaves only) ──
  const diff: Array<{ kind: string; code: string; local: string; live: string }> = [];
  for (const [code, path] of Array.from(local)) {
    const c = liveAll.get(code);
    if (!c) diff.push({ kind: 'removed', code, local: path, live: '' });
    else if (!c.last) diff.push({ kind: 'no_longer_leaf', code, local: path, live: norm(c.wholeCategoryName) });
    else if (norm(c.wholeCategoryName) !== path) diff.push({ kind: 'renamed_or_moved', code, local: path, live: norm(c.wholeCategoryName) });
  }
  for (const c of tree) {
    if (c.last && !local.has(String(c.id))) diff.push({ kind: 'added', code: String(c.id), local: '', live: norm(c.wholeCategoryName) });
  }
  writeFileSync(
    join(outDir, 'category_tree_diff_2026-12-27.csv'),
    '\ufeff' + ['kind,code,local_path,live_path,products_using,cached_mappings_using',
      ...diff.map((d) => [d.kind, d.code, d.local, d.live, productUse.get(d.code) ?? 0, mappingUse.get(d.code) ?? 0].map(csv).join(','))].join('\n') + '\n',
  );

  // ── published products ──
  const published = all.filter((p) => p.naverProductId);
  const byOrigin = new Map<string, { categoryId: string; status: string; name: string }>();
  let totalPages = 1;
  let storeTotal = 0;
  const statuses = ['WAIT', 'SALE', 'OUTOFSTOCK', 'UNADMISSION', 'REJECTION', 'SUSPENSION', 'CLOSE', 'PROHIBITION'];
  for (let page = 1; page <= totalPages; page++) {
    const res: any = await naverRequest('POST', SEARCH_PATH, { productStatusTypes: statuses, page, size: 100 });
    totalPages = Number(res?.totalPages ?? 1);
    storeTotal = Number(res?.totalElements ?? 0);
    for (const c of res?.contents ?? []) {
      const cp = c?.channelProducts?.[0];
      if (!cp) continue;
      byOrigin.set(String(c.originProductNo ?? cp.originProductNo), {
        categoryId: cp.categoryId ? String(cp.categoryId) : '',
        status: cp.statusType ?? '',
        name: cp.name ?? '',
      });
    }
  }

  const rows: Array<Record<string, string>> = [];
  let detailReads = 0;
  for (const p of published) {
    const found = byOrigin.get(p.naverProductId!);
    const ours = p.naverCategoryCode ?? '';
    let theirs = found?.categoryId ?? '';
    let source = theirs ? 'search' : '';
    let error = '';
    if (!theirs || theirs !== ours) {
      try {
        const detail: any = await getProduct(p.naverProductId!);
        detailReads++;
        const leaf = String(detail?.originProduct?.leafCategoryId ?? '');
        if (leaf) {
          source = theirs && leaf !== theirs ? `origin(search=${theirs})` : 'origin';
          theirs = leaf;
        }
      } catch (e) {
        error = (e instanceof Error ? e.message : String(e)).slice(0, 120);
      }
    }
    let result = 'unreadable';
    if (theirs) {
      if (!ours) result = 'ours_empty';
      else if (ours === theirs) result = 'match';
      else {
        const a = (ourPath(ours) || livePath(ours)).split('>');
        const b = (livePath(theirs) || ourPath(theirs)).split('>');
        result = a[0] !== b[0] ? 'differs_d1' : a[1] !== b[1] ? 'differs_d2' : 'differs_leaf';
      }
    }
    rows.push({
      productId: p.id,
      originProductNo: p.naverProductId!,
      name: p.name,
      naverName: found?.name ?? '',
      status: found?.status ?? '',
      ourCode: ours,
      ourPath: ourPath(ours),
      naverCode: theirs,
      naverPath: livePath(theirs),
      result,
      source,
      error,
    });
  }
  const cols = Object.keys(rows[0] ?? {});
  writeFileSync(
    join(outDir, 'category_compare_2026-12-27.csv'),
    '\ufeff' + [cols.join(','), ...rows.map((r) => cols.map((c) => csv(r[c])).join(','))].join('\n') + '\n',
  );

  const tally = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
  const dbOrigins = new Set(published.map((p) => p.naverProductId));
  console.log(JSON.stringify({
    masterGeneratedAt: CATEGORY_MASTER_GENERATED_AT,
    localLeaves: local.size,
    liveNodes: tree.length,
    liveLeaves: tree.filter((c) => c.last).length,
    treeDiff: tally(diff.map((d) => d.kind)),
    treeDiffUsedByUs: diff.filter((d) => productUse.has(d.code) || mappingUse.has(d.code))
      .map((d) => ({ ...d, products: productUse.get(d.code) ?? 0, mappings: mappingUse.get(d.code) ?? 0 })),
    productsInDb: all.length,
    published: published.length,
    storeTotal,
    storeNotInDb: Array.from(byOrigin.keys()).filter((k) => !dbOrigins.has(k)).length,
    detailReads,
    result: tally(rows.map((r) => r.result)),
    status: tally(rows.map((r) => r.status || '(not in search)')),
    mappingSources: tally(mappings.map((m) => m.source)),
  }, null, 1));
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('[audit-category] failed:', e instanceof Error ? e.message : e);
  process.exit(1);
});
