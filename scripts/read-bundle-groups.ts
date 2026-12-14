// scripts/read-bundle-groups.ts
// ============================================================================
// BUNDLE-GROUP-READ (2026-12-14) — READ ONLY. Lists the store's delivery
// bundle groups and how each one charges (smallest / largest fee), plus how
// many published products sit in each group.
//
// Endpoint: GET /v1/product-delivery-info/bundle-groups. apicenter (the
// official docs host) is not reachable from this machine, so the endpoint is
// taken from an agency trace list on github.com/commerce-api-naver/api-agency
// issue #1124 (bundle group list call). The response shape is not documented
// here; the live response (2026-12-14) is a page { contents, page, size,
// totalElements, totalPages, first, last } of groups { id, name, usable,
// baseGroup, deliveryFeeChargeMethodType (MAX / MIN seen as MAX), deliveryFeeByArea }.
// Unknown keys are still printed so a shape change shows up.
// Nothing is written: GET calls only, no PUT/POST.
//
// Usage:
//   npx tsx scripts/read-bundle-groups.ts                 # groups only
//   npx tsx scripts/read-bundle-groups.ts --with-products # + GET each published
//                                                         #   origin product (2 RPS)
//   --raw   print the full first response page as JSON
// ============================================================================
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd(), true);

type Json = Record<string, unknown>;

function groupsOf(res: unknown): Json[] {
  if (Array.isArray(res)) return res as Json[];
  if (res && typeof res === 'object') {
    for (const k of ['contents', 'bundleGroups', 'deliveryBundleGroups', 'data', 'items', 'list']) {
      const v = (res as Json)[k];
      if (Array.isArray(v)) return v as Json[];
      if (v && typeof v === 'object') {
        const inner = groupsOf(v);
        if (inner.length) return inner;
      }
    }
  }
  return [];
}

async function main() {
  const args = process.argv.slice(2);
  const withProducts = args.includes('--with-products');
  const raw = args.includes('--raw');
  const { naverRequest, getProduct } = await import('../src/lib/naver/api-client');

  console.log('[read-bundle-groups] READ ONLY · GET /v1/product-delivery-info/bundle-groups');
  const groups: Json[] = [];
  let firstKeys: string[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await naverRequest<Json>('GET', `/v1/product-delivery-info/bundle-groups?page=${page}&size=50`);
    if (raw && page === 1) console.log(JSON.stringify(res, null, 2).slice(0, 6000));
    if (page === 1) firstKeys = Object.keys(res ?? {});
    groups.push(...groupsOf(res));
    if (!res || res.last === true || Number(res.totalPages ?? 1) <= page) break;
  }
  console.log(`응답 최상위 키: ${firstKeys.join(', ')} · 그룹 ${groups.length}개`);
  if (!groups.length) {
    console.log('그룹 목록을 찾지 못했습니다. --raw 로 응답 모양을 확인하세요.');
    return;
  }
  const known = ['id', 'name', 'usable', 'baseGroup', 'deliveryFeeChargeMethodType', 'deliveryFeeByArea'];
  const extra = Object.keys(groups[0]).filter((k) => !known.includes(k));
  if (extra.length) console.log(`새 필드: ${extra.join(', ')}`);

  let counts: Map<string, number> | null = null;
  let readErrors = 0;
  if (withProducts) {
    const { prisma } = await import('../src/lib/prisma');
    const { readStoreDelivery } = await import('../src/lib/shipping/shipping-drift');
    const products = await prisma.product.findMany({ where: { naverProductId: { not: null } }, select: { naverProductId: true } });
    console.log(`발행 상품 ${products.length}개 원상품 조회 중 (GET, 2 RPS)...`);
    counts = new Map();
    for (let i = 0; i < products.length; i++) {
      try {
        const d = readStoreDelivery(await getProduct(products[i].naverProductId!));
        const key = d?.bundleUsable === false ? 'unused' : d?.bundleGroupId != null ? String(d.bundleGroupId) : 'default';
        counts.set(key, (counts.get(key) ?? 0) + 1);
      } catch {
        readErrors++;
      }
      if ((i + 1) % 50 === 0) console.log(`  ... ${i + 1}/${products.length}`);
    }
    await prisma.$disconnect();
  }

  console.log('\n그룹 ID\t계산 방식\t기본\t사용\t제주/도서산간\t상품 수\t이름');
  for (const g of groups) {
    const area = (g.deliveryFeeByArea ?? {}) as Json;
    const n = counts ? counts.get(String(g.id)) ?? 0 : '-';
    console.log([
      g.id, g.deliveryFeeChargeMethodType ?? '?', g.baseGroup ? '기본' : '', g.usable === false ? '안 씀' : '씀',
      `${area.area2extraFee ?? '-'}/${area.area3extraFee ?? '-'}`, n, g.name,
    ].join('\t'));
  }
  const byMethod = new Map<string, number>();
  for (const g of groups) byMethod.set(String(g.deliveryFeeChargeMethodType), (byMethod.get(String(g.deliveryFeeChargeMethodType)) ?? 0) + 1);
  console.log(`계산 방식: ${Array.from(byMethod.entries()).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  if (counts) {
    const known = new Set(groups.map((g) => String(g.id)));
    const other = Array.from(counts.entries()).filter(([k]) => !known.has(k));
    if (other.length) console.log(`목록 밖: ${other.map(([k, v]) => `${k} ${v}`).join(' · ')} (default = 그룹 지정 없음, unused = 묶음배송 안 씀)`);
    if (readErrors) console.log(`조회 실패 상품 ${readErrors}개`);
  }
  console.log('\n읽기 전용: 아무것도 바꾸지 않았습니다.');
}

main().catch((e) => {
  console.error('[read-bundle-groups] 실패:', e instanceof Error ? e.message : e);
  process.exit(1);
});
