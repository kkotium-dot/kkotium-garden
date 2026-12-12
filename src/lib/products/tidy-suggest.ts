// src/lib/products/tidy-suggest.ts
// ============================================================================
// O (2026-12-12, D-TIDY-1 operator decision: hybrid) — when to suggest tidying
// an unpublished draft. Age alone (60 days since last edit) was the old rule;
// it now combines with the supplier state of the draft's supplier code:
//   1) supplier code gone from the supplier / sale ended -> suggest now
//   2) supplier still sells it (or not polled yet)        -> 45 days after last edit
//   3) no supplier code                                   -> 30 days after last edit
// Store-deleted listings (naver_status_type DELETED) are always suggested.
// Listings live on the store are never part of this list.
//
// PURE (no I/O) — the server loader is tidy-suggest-load.ts. Supplier-state
// rules are not re-invented here: callers pass the source-gone flag from
// countLeadingNegatives/isSourceGoneFromCount and the latest snapshot status,
// compared against disposition.ts SUPPLIER_ENDED_STATUSES.
// ============================================================================

import { SUPPLIER_ENDED_STATUSES } from './disposition';

export const TIDY_DAYS_ON_SALE = 45;
export const TIDY_DAYS_NO_CODE = 30;

export type TidyKind =
  | 'storeDeleted' // listing deleted on the store, app row left behind
  | 'supplierGone' // rule 1
  | 'staleOnSale' // rule 2, past 45 days
  | 'staleNoCode' // rule 3, past 30 days
  | 'draft'; // not (yet) a suggestion

export interface TidyInput {
  naverProductId: string | null;
  naver_status_type: string | null;
  updatedAt: Date | string;
  supplier_product_code: string | null;
  /** isSourceGoneFromCount(...) for this product. */
  sourceGone: boolean;
  /** Status of the newest inventory snapshot (shared vocabulary), if any. */
  latestSupplierStatus: string | null;
}

export interface TidyVerdict {
  kind: TidyKind;
  suggest: boolean;
  /** Days since last edit (floored). */
  ageDays: number;
  /** For a non-suggested draft: days until the age rule would suggest it. */
  daysLeft: number | null;
  /** Which rule applies — drives the badge text. */
  basis: 'store' | 'supplierGone' | 'onSale' | 'noCode';
}

const DAY_MS = 86_400_000;

/** Returns null for listings that are live on the store (not tidy material). */
export function decideTidy(p: TidyInput, now: number = Date.now()): TidyVerdict | null {
  const ageDays = Math.max(0, Math.floor((now - new Date(p.updatedAt).getTime()) / DAY_MS));
  if (p.naverProductId) {
    if (p.naver_status_type === 'DELETED') return { kind: 'storeDeleted', suggest: true, ageDays, daysLeft: null, basis: 'store' };
    return null;
  }
  const hasCode = !!p.supplier_product_code?.trim();
  if (hasCode) {
    const ended = !!p.latestSupplierStatus && SUPPLIER_ENDED_STATUSES.includes(p.latestSupplierStatus);
    if (p.sourceGone || ended) return { kind: 'supplierGone', suggest: true, ageDays, daysLeft: null, basis: 'supplierGone' };
    const left = TIDY_DAYS_ON_SALE - ageDays;
    return left <= 0
      ? { kind: 'staleOnSale', suggest: true, ageDays, daysLeft: null, basis: 'onSale' }
      : { kind: 'draft', suggest: false, ageDays, daysLeft: left, basis: 'onSale' };
  }
  const left = TIDY_DAYS_NO_CODE - ageDays;
  return left <= 0
    ? { kind: 'staleNoCode', suggest: true, ageDays, daysLeft: null, basis: 'noCode' }
    : { kind: 'draft', suggest: false, ageDays, daysLeft: left, basis: 'noCode' };
}

/** Badge text (Korean UI copy) for a verdict. */
export function tidyReasonText(v: TidyVerdict): string {
  switch (v.kind) {
    case 'storeDeleted':
      return '스토어에서 삭제됨';
    case 'supplierGone':
      return '공급사에서 사라짐·판매종료';
    case 'staleOnSale':
      return `공급사 판매중 · ${v.ageDays}일 손대지 않음(${TIDY_DAYS_ON_SALE}일 기준)`;
    case 'staleNoCode':
      return `공급처 코드 없음 · ${v.ageDays}일 손대지 않음(${TIDY_DAYS_NO_CODE}일 기준)`;
    default:
      return v.basis === 'noCode'
        ? `미발행 초안 · 공급처 코드 없음 · ${v.daysLeft}일 뒤 정리 제안`
        : `미발행 초안 · ${v.daysLeft}일 뒤 정리 제안`;
  }
}
