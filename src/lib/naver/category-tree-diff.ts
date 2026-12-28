// src/lib/naver/category-tree-diff.ts
// ============================================================================
// CAT-D (2026-12-27): compare the local leaf master with the live Naver tree
// (GET /v1/categories). Pure — the caller does the read and the DB query.
// ============================================================================

import { NAVER_CATEGORIES_FULL, type NaverCategoryEntry } from './naver-categories-full';

export interface LiveCategory {
  id: string;
  wholeCategoryName: string; // 'd1>d2>d3>d4'
  last: boolean;             // leaf
}

export interface CategoryChange {
  code: string;
  kind: 'removed' | 'renamed';
  local: string;
  live: string; // '' when removed
}

export interface CategoryTreeDiff {
  changes: CategoryChange[]; // local codes that no longer match Naver
  added: string[];           // live leaf codes missing locally
}

const norm = (path: string) => path.split('>').map((s) => s.trim()).filter(Boolean).join('>');

export function diffCategoryTree(
  live: LiveCategory[],
  local: NaverCategoryEntry[] = NAVER_CATEGORIES_FULL,
): CategoryTreeDiff {
  const liveLeaves = new Map(live.filter((c) => c.last).map((c) => [String(c.id), norm(c.wholeCategoryName)]));
  const localCodes = new Set(local.map((c) => c.code));
  const changes: CategoryChange[] = [];
  for (const c of local) {
    const path = norm([c.d1, c.d2, c.d3, c.d4].join('>'));
    const now = liveLeaves.get(c.code);
    if (now === undefined) changes.push({ code: c.code, kind: 'removed', local: path, live: '' });
    else if (now !== path) changes.push({ code: c.code, kind: 'renamed', local: path, live: now });
  }
  return { changes, added: Array.from(liveLeaves.keys()).filter((id) => !localCodes.has(id)) };
}

const MAX_LINES = 10;

/**
 * Operator alert for changed categories that registered products use.
 * Returns null when no product is affected (nothing to send).
 */
export function buildCategoryAlert(
  diff: CategoryTreeDiff,
  productsByCode: Map<string, number>,
): string | null {
  const affected = diff.changes.filter((c) => (productsByCode.get(c.code) ?? 0) > 0);
  if (affected.length === 0) return null;
  const total = affected.reduce((n, c) => n + (productsByCode.get(c.code) ?? 0), 0);
  const lines = affected.slice(0, MAX_LINES).map((c) =>
    c.kind === 'removed'
      ? `· 없어짐: ${c.local} (상품 ${productsByCode.get(c.code)}개)`
      : `· 이름 바뀜: ${c.local} → ${c.live} (상품 ${productsByCode.get(c.code)}개)`,
  );
  if (affected.length > MAX_LINES) lines.push(`· 그 밖에 ${affected.length - MAX_LINES}개 카테고리`);
  return [
    `📦 **네이버 카테고리 변경** — 내 상품 ${total}개가 바뀐 카테고리를 쓰고 있어요`,
    ...lines,
    '없어진 카테고리의 상품은 씨앗심기에서 새 카테고리를 골라 주세요. 카테고리 목록 갱신도 필요해요.',
  ].join('\n');
}
