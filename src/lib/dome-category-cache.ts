// src/lib/dome-category-cache.ts
// ============================================================================
// Sprint 6-E (Session F = Phase 5): Domeggook Category Cache
// ============================================================================
//
// Two complementary caches with a single goal: cut the per-product Gemini
// AI call in /api/category/suggest from "always" to "cache miss only".
//
// 1. DomeCategory — refreshed weekly from getCat ver 2.0. Used as authoritative
//    reference for dome-side category codes + names.
//
// 2. CategoryMapping — learned cache. Two lookup-kinds:
//      - 'dome_code'  (key = dome categoryCode) — set when we crawl a product
//                     and know its dome category. Stable signal.
//      - 'name_hash'  (key = normalized product name token-hash) — set when
//                     we only have the product name (no dome code yet) and
//                     fall back to AI. Stable across re-tries of the same name.
//
// Hit-rate strategy:
//   On every /api/category/suggest call we first try CategoryMapping by both
//   lookup-kinds, then fall through to AI / fallback rules. Successful AI
//   results are written back so the next call with the same key short-circuits.
//
// Cron integration:
//   refreshDomeCategoryTree() is called from /api/cron/weekly (no new vercel
//   cron — Hobby plan 2 cron limit avoided). Domeggook categories change
//   slowly; weekly is plenty.
// ============================================================================

import { createHash } from 'crypto';
import { prisma } from '@/lib/prisma';
import { getAdapter } from '@/lib/sources';
import { isTrustedMappingSource } from '@/lib/naver/category-mapping-trust';

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------

// #351 (2026-08-27, UCE-7 캐시포이즌 재발 방지): bump this whenever the
// CATEGORY-MATCHING LOGIC changes in a way that could change what a cached
// row should say — category-deterministic-matcher.ts scoring/tiers, the
// route.ts low-confidence AI-escalation gate, or rankByScore's ordering. The
// version is baked into the storage KEY (see normalizeKey below), so a bump
// makes every prior cache row unreachable by construction — no manual
// `DELETE FROM category_mappings` hunt required (that manual-delete cycle is
// exactly what caused the UCE-7 production incident: the code was fixed but
// 3 stale rows kept serving the pre-fix answer because nothing told the
// cache the logic underneath it had changed). Bump this NUMBER, not the
// scheme — old rows are simply orphaned, never deleted, and age out via
// Postgres storage cost alone (negligible at this table's size).
//
// v2 (2026-09-04, UCE-10): branchBreadthBonus tie-break replacing
// isLeafItself + "용" 제거 정규화 fallback in termMatchScore — both change
// deterministic-matcher scoring/winners for previously-cached rows.
//
// v3 (2026-09-04, UCE-11 결함A): COMPOUND_NOUNS에 -이 어미 상품 식별자
// 6종(넥타이·손잡이·재떨이·손톱깎이·딸랑이·지팡이) 추가 — extractNouns의
// nouns/headNoun 출력이 바뀌므로 이 값을 소비하는 매칭·스코어링 결과가
// 달라질 수 있는 입력들에 한해 캐시 무효화.
//
// v4 (2026-09-05, UCE-11 결함C): termMatchScore의 slash-packed 라벨 partial
// coverage가 파편 개수와 무관한 flat ×0.5였던 것을 파편 매칭 비율
// (matched/parts)로 교체 — "얼음트레이"류가 "내솥/패킹/트레이"의 "트레이"
// 파편 1개만 걸려 정확히 20.00점을 받고 isDeterministicLowConfidence의
// `< 20` 경계를 통과해버리던 오분류를 근본에서 억제(부수로 `<=`로 안전망도
// 강화). 슬래시 라벨이 관여하는 모든 부분매칭 스코어가 재계산되므로 캐시
// 무효화.
//
// v5 (2026-09-05, UCE-11 결함D+E): (D) headNounWeight의 역방향 포함관계
// (`term.includes(p)`)가 토크나이저가 못 쪼갠 단일-명사 상품명("실리콘트레이"
// 등)에서 위치와 무관하게 부스트를 줘 "실리콘트레이"→공구>접착용품처럼
// 확신구간(lowConf=false) 오분류를 만들던 것을, 그 케이스(modifierNouns가
// 빈 경우)에 한해 머리명사 말미 위치(`term.endsWith(p)`)로 제한 — 스코어링
// 결과가 바뀌므로 캐시 무효화. (E는 route.ts의 캐시 저장/개입큐 정책
// 변경이라 매처 스코어 자체는 안 바뀌지만, 같은 배포 묶음이라 버전을 함께
// 올린다.)
//
// v6 (2026-09-06, UCE-11 결함F, task_b37526ed): headNounWeight가 slash-packed
// 라벨의 PARTIAL 매칭(matched.length < parts.length)에도 위치 일치만으로
// 무조건 전체 HEAD_NOUN_BOOST(×3)를 부여하던 것을 제한 — "미니/우드/
// 스텐받침"류가 "비눗갑/홀더/받침"(3파편 중 "받침" 1개만 매칭)에서 그
// "받침" 파편이 헤드노운 말미와 우연히 일치한다는 이유로 결함C의
// matched/parts 페널티(11.67점)를 다시 35점으로 부스트해 확신구간에
// 오분류되던 것을 근본수정. label이 headNoun을 완전히 포함/일치하는
// strongHeadMatch("컵받침"=="컵받침")는 partial 여부와 무관하게 부스트
// 유지, 나머지 약한(weak) 위치 일치만 partial일 때 부스트 거부. 스코어링
// 결과가 바뀌므로 캐시 무효화.
// v7 (2026-09-06, UCE-11 결함B 재점검): 동음이의 리프 충돌("우산" 등) —
// top이 다른 d1의 더 넓은 동명 d3 브랜치와 경합하는 진짜 말단(d4) 리프이고
// 상품명에 top 자신의 d2가 문맥으로 없으면 homonymUnconfirmed로 표시,
// isDeterministicLowConfidence가 이를 저신뢰로 처리(CONFLICT_CEILING을
// 우회하지 않던 고득점 확신오답을 잡음). 단순 점수차 임계는 넥타이 회귀를
// 내므로 금지(Desktop 시뮬 사전확인) — 구조적 신호(top이 진짜 리프인지 vs
// 경쟁자가 더 넓은 브랜치인지)만 사용. 저신뢰 판정이 바뀌므로(스코어 자체는
// 안 바뀜) 캐시 무효화.
export const CATEGORY_MATCH_LOGIC_VERSION = 7;

export type LookupKind = 'dome_code' | 'name_hash';
// UCE-1 (2026-08-27): 'deterministic' = category-deterministic-matcher.ts
// (matched against the full master, no AI). 'unresolved' = neither
// deterministic nor AI found anything; the suggestion (if any) came from the
// Naver page-1 distribution synthesis path alone. 'fallback' retained for
// legacy rows written before this change; no code writes it anymore.
export type MappingSource = 'deterministic' | 'ai' | 'unresolved' | 'fallback' | 'manual';

export interface CachedMapping {
  d1: string;
  d2: string;
  d3: string;
  d4: string | null;
  naverCategoryCode: string | null;
  confidence: number;
  source: MappingSource;
  hitCount: number;
}

export interface RefreshResult {
  fetched: number;
  upserted: number;
  durationMs: number;
}

// ----------------------------------------------------------------------------
// Mapping cache CRUD
// ----------------------------------------------------------------------------

/**
 * Look up a learned mapping. Returns null on miss. Increments hitCount +
 * lastHitAt on hit so the cache reflects real usage.
 */
export async function getCachedMapping(
  kind: LookupKind,
  key: string,
): Promise<CachedMapping | null> {
  const normalizedKey = normalizeKey(kind, key);
  if (!normalizedKey) return null;

  const row = await prisma.categoryMapping.findUnique({
    where: { lookupKind_lookupKey: { lookupKind: kind, lookupKey: normalizedKey } },
  });
  // CAT-C: matcher-only rows are read as absent.
  if (!row || !isTrustedMappingSource(row.source)) return null;

  // Update hit stats best-effort (do not block on failure)
  prisma.categoryMapping.update({
    where: { id: row.id },
    data: { hitCount: { increment: 1 }, lastHitAt: new Date() },
  }).catch(() => undefined);

  return {
    d1: row.naverD1,
    d2: row.naverD2,
    d3: row.naverD3,
    d4: row.naverD4,
    naverCategoryCode: row.naverCategoryCode,
    confidence: row.confidence,
    source: row.source as MappingSource,
    hitCount: row.hitCount,
  };
}

/**
 * Save (upsert) a learned mapping. Used after AI / fallback path succeeds.
 * Re-saving the same key resets confidence + source (treat newest as truth).
 */
export async function saveMapping(args: {
  kind: LookupKind;
  key: string;
  d1: string;
  d2: string;
  d3: string;
  d4?: string | null;
  naverCategoryCode?: string | null;
  confidence: number;
  source: MappingSource;
}): Promise<void> {
  const normalizedKey = normalizeKey(args.kind, args.key);
  if (!normalizedKey) return;

  await prisma.categoryMapping.upsert({
    where: { lookupKind_lookupKey: { lookupKind: args.kind, lookupKey: normalizedKey } },
    create: {
      lookupKind: args.kind,
      lookupKey:  normalizedKey,
      naverD1:    args.d1,
      naverD2:    args.d2,
      naverD3:    args.d3,
      naverD4:    args.d4 ?? null,
      naverCategoryCode: args.naverCategoryCode ?? null,
      confidence: clampConfidence(args.confidence),
      source:     args.source,
    },
    update: {
      naverD1:    args.d1,
      naverD2:    args.d2,
      naverD3:    args.d3,
      naverD4:    args.d4 ?? null,
      naverCategoryCode: args.naverCategoryCode ?? null,
      confidence: clampConfidence(args.confidence),
      source:     args.source,
    },
  });
}

/**
 * Build the name_hash key from a product name. Stable across whitespace
 * variations and case (Korean tokens preserved verbatim).
 */
export function nameHashKey(productName: string): string {
  const normalized = productName.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normalized) return '';
  return createHash('sha1').update(normalized).digest('hex').slice(0, 32);
}

// ----------------------------------------------------------------------------
// Dome tree cache (refreshed weekly)
// ----------------------------------------------------------------------------

/**
 * Pull the full domeggook category tree from getCat ver 2.0 and upsert into
 * `dome_categories`. Idempotent — re-running just refreshes refreshed_at and
 * any name/count drift. Returns counts for cron logging.
 */
export async function refreshDomeCategoryTree(): Promise<RefreshResult> {
  const startedAt = Date.now();
  const adapter = getAdapter('DMM');
  if (!adapter) {
    return { fetched: 0, upserted: 0, durationMs: Date.now() - startedAt };
  }

  const categories = await adapter.getCategories();

  // Batch via createMany with skipDuplicates + then upsert known codes.
  // For postgres we use a single SQL UPSERT loop to avoid N+1 round-trips
  // exceeding the cron timeout window. Categories are bounded to ~5k rows
  // so this is well within memory.
  let upserted = 0;
  // Chunked upsert: prisma does not yet support array upsert, so we serialize.
  for (const c of categories) {
    await prisma.domeCategory.upsert({
      where: { code: c.code },
      create: {
        code: c.code,
        name: c.name,
        depth: c.depth,
        parentCode: c.parentCode,
        itemCount: c.itemCount,
      },
      update: {
        name: c.name,
        depth: c.depth,
        parentCode: c.parentCode,
        itemCount: c.itemCount,
        refreshedAt: new Date(),
      },
    });
    upserted += 1;
  }

  return { fetched: categories.length, upserted, durationMs: Date.now() - startedAt };
}

/**
 * Read the cached dome category tree. Returns empty array when the cache has
 * not been populated yet (first run before weekly cron).
 */
export async function readCachedDomeTree(): Promise<
  Array<{ code: string; name: string; depth: number; parentCode: string | null; itemCount: number }>
> {
  return prisma.domeCategory.findMany({
    orderBy: [{ depth: 'asc' }, { name: 'asc' }],
    select: { code: true, name: true, depth: true, parentCode: true, itemCount: true },
  });
}

// ----------------------------------------------------------------------------
// Internal helpers
// ----------------------------------------------------------------------------

function normalizeKey(kind: LookupKind, key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  // dome codes are short numeric strings; preserve as-is. name_hash already
  // hex-encoded by nameHashKey. Truncate defensively to schema limit.
  // #351: logic version suffix — see CATEGORY_MATCH_LOGIC_VERSION above.
  return `${trimmed}.v${CATEGORY_MATCH_LOGIC_VERSION}`.slice(0, 120);
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 70;
  return Math.max(0, Math.min(100, Math.round(value)));
}
