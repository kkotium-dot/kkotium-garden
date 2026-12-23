// src/lib/hooks/useDashboardData.ts
// Option D (2026-05-03) — shared SWR hooks for dashboard live data
//
// Design principles:
//  1. Single source of truth for SWR options across all dashboard surfaces
//     (sidebar badges + dashboard widgets) so polling cadence and focus
//     behavior stay consistent.
//  2. Each domain hook is a thin wrapper around useSWR with a typed return
//     so widgets do not have to repeat `.data?.summary?` style optional
//     chains.
//  3. Conditional fetching is supported via the `key === null` SWR contract
//     so widgets that already receive data via props (e.g. DailyPlanWidget
//     when used inside the dashboard page) can opt out of fetching.
//  4. Generalization of the pattern proven in Option C (Sidebar.tsx v10).

import useSWR, { type SWRConfiguration } from 'swr';
import { POLL_INTERVAL_MS } from '@/lib/polling';

// ─── Defaults shared by every dashboard hook ────────────────────────────────
// These were validated end-to-end in Option C (Sidebar.tsx) — keep in sync.
export const DASHBOARD_SWR_DEFAULTS: SWRConfiguration = {
  refreshInterval: POLL_INTERVAL_MS, // poll every 3 min (visible tab only)
  revalidateOnFocus: true,    // refetch when user returns to the tab
  dedupingInterval: 10_000,   // suppress duplicate fetches within 10s
  keepPreviousData: true,     // avoid flicker on revalidation
};

// Slower profile for /api/dashboard/stats only. That route rebuilds the
// disposition verdicts (inventory history), so polling it every 60s (the old default) from both
// the sidebar and the dashboard was the main Supabase egress driver.
// The counts it feeds move with crons hours apart; 5 minutes is plenty, and
// revalidateOnFocus still refreshes as soon as the user returns. (2026-12-13)
export const DASHBOARD_STATS_SWR: SWRConfiguration = {
  ...DASHBOARD_SWR_DEFAULTS,
  refreshInterval: 300_000,
  dedupingInterval: 30_000,
};

// Generic JSON fetcher reused by every hook below.
const jsonFetcher = <T>(url: string): Promise<T> =>
  fetch(url).then((r) => r.json() as Promise<T>);

// ─── 1. Sidebar stats ───────────────────────────────────────────────────────
// Replaces the inline useSWR call in src/components/layout/Sidebar.tsx (v10).
// Keeps the badge counts derivation in one place so the sidebar component
// stays focused on rendering.

interface SidebarStatsApiResponse {
  success?: boolean;
  data?: {
    summary?: {
      sourcingCount?: number;
      zombieCount?: number;
      todayOrderCount?: number;
      draftProducts?: number;
      outOfStockProducts?: number;
    };
  };
}

export interface SidebarBadgeCounts {
  sourcingCount: number;
  zombieCount: number;
  ordersCount: number;
  draftCount: number;
  oosCount: number;
}

export function useSidebarStats(): {
  counts: SidebarBadgeCounts | null;
  isLoading: boolean;
} {
  const { data, isLoading } = useSWR<SidebarStatsApiResponse>(
    '/api/dashboard/stats?period=all',
    jsonFetcher,
    DASHBOARD_STATS_SWR,
  );

  const summary = data?.success ? data?.data?.summary : undefined;
  const counts: SidebarBadgeCounts | null = summary
    ? {
        sourcingCount: summary.sourcingCount       ?? 0,
        zombieCount:   summary.zombieCount         ?? 0,
        ordersCount:   summary.todayOrderCount     ?? 0,
        draftCount:    summary.draftProducts       ?? 0,
        oosCount:      summary.outOfStockProducts  ?? 0,
      }
    : null;

  return { counts, isLoading };
}

// ─── 2. Profitability ────────────────────────────────────────────────────────
// Used by ProfitabilityWidget (dashboard).

export interface ProfitabilityApiData {
  summary: {
    totalProducts: number;
    activeCount: number;
    avgMarginNormal: number;
    avgMarginMarketing: number;
    totalFeeNormal: number;
    totalFeeMarketing: number;
    totalFeeSaved: number;
    totalProfitNormal: number;
    totalProfitMarketing: number;
    monthlySimulation: {
      normal: number;
      marketing: number;
      difference: number;
    };
  };
  distribution: {
    excellent: number;
    good: number;
    normal: number;
    low: number;
    danger: number;
  };
  top5: Array<{ id: string; name: string; sku: string; profitNormal: number; marginNormal: number }>;
  bottom5: Array<{ id: string; name: string; sku: string; profitNormal: number; marginNormal: number }>;
  feeComparison: {
    normalRate: number;
    marketingRate: number;
    savedRate: number;
    salesFeeNormal: number;
    salesFeeMarketing: number;
    reformDate: string;
    reformNote: string;
  };
}

interface ProfitabilityApiResponse {
  success?: boolean;
  data?: ProfitabilityApiData;
}

export function useProfitability(): {
  data: ProfitabilityApiData | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate } = useSWR<ProfitabilityApiResponse>(
    '/api/profitability',
    jsonFetcher,
    DASHBOARD_SWR_DEFAULTS,
  );

  return {
    data: data?.success ? data?.data ?? null : null,
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ─── 3. Products list (for DailyPlanWidget + Garden Warehouse page) ─────────
// Conditional fetch: when the parent already passes products via props the
// widget should NOT trigger a network request. SWR honours `key === null` by
// skipping the fetch entirely, which is exactly what we need.
//
// PART A3-3b (2026-05-05) — generic strengthening so the Garden Warehouse
// page (products/page.tsx) can narrow `rawProducts` to its strict `Product[]`
// type without forcing every other caller to adopt the strict shape. Existing
// callers (dashboard/page.tsx, DailyPlanWidget.tsx) keep `unknown[]` via the
// default generic, so they are not affected by this change.
//
// New surface (additive, all opt-in for migration):
//   - generic `<T = unknown[]>` for caller-side narrowing
//   - `isValidating` for parity with peer hooks (Profitability, NaverSeoProducts...)
//   - `error: string | null` so consumers can drop manual try/catch + setError state
//   - `setRawProducts(updater)` to mutate the SWR cache for optimistic updates
//     without forcing a refetch (used by inline-edit, status toggle, bulk status)

// The shape returned by /api/products is loose (partial server-side schema),
// so we keep the inner type as `unknown[]` and let the widget/page normalize
// it. The generic `T` only narrows what consumers see — internally the SWR
// cache still holds the full RawProductsApiResponse envelope.
type RawProductsApiResponse = {
  products?: unknown[];
  data?: unknown[];
};

export function useProductsList<T = unknown[]>(options?: {
  /** Skip the SWR fetch entirely (e.g. parent provides products). */
  enabled?: boolean;
  /** Override the limit query param. Default: 200. */
  limit?: number;
}): {
  rawProducts: T | null;
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  /** Force a re-fetch (e.g. after DELETE / POST /api/products). */
  refresh: () => void;
  /** Optimistically update the cached list without triggering a network refetch. */
  setRawProducts: (updater: (prev: T) => T) => void;
} {
  const enabled = options?.enabled ?? true;
  const limit = options?.limit ?? 200;
  const key = enabled ? `/api/products?limit=${limit}` : null;

  const { data, isLoading, isValidating, mutate, error: swrError } = useSWR<RawProductsApiResponse>(
    key,
    jsonFetcher,
    DASHBOARD_SWR_DEFAULTS,
  );

  const rawProducts = data
    ? ((data.products ?? data.data ?? []) as unknown as T)
    : null;

  const errorMsg: string | null = swrError
    ? (swrError instanceof Error ? swrError.message : 'Unknown error')
    : null;

  return {
    rawProducts,
    isLoading,
    isValidating,
    error: errorMsg,
    refresh: () => { void mutate(); },
    setRawProducts: (updater) => {
      void mutate((current) => {
        // Pull the current list out of the response envelope, run the caller's
        // updater against the narrow type, then write the result back into the
        // `products` field. Consumers always read `products ?? data ?? []` so
        // this is sufficient regardless of which field the server populated.
        const currentList = current
          ? ((current.products ?? current.data ?? []) as unknown as T)
          : ([] as unknown as T);
        const next = updater(currentList);
        return { ...(current ?? {}), products: next as unknown as unknown[] };
      }, { revalidate: false });
    },
  };
}


// ============================================================================
// OPTION E (2026-05-03) — MID priority hooks
// 5 additional hooks for MID-priority dashboard widgets.
// Refresh intervals tuned per widget data freshness value:
//   - Good Service       : 5 min   (sales counters update gradually)
//   - DataLab Trend      : 24h     (category trend data is daily)
//   - Sourcing Recommend : 24h     (BlueOcean recommendation cached)
//   - Review Growth      : 5 min   (manual count entry, infrequent)
//   - Upload Readiness   : 60s     (DRAFT changes are frequent, HIGH equiv)
// ============================================================================

// ─── Refresh interval profiles ──────────────────────────────────────────────
const FIVE_MIN_MS    = 5 * 60 * 1000;       // 300_000
const ONE_HOUR_MS    = 60 * 60 * 1000;      // 3_600_000
const ONE_DAY_MS     = 24 * 60 * 60 * 1000; // 86_400_000

const SWR_PROFILE_5MIN: SWRConfiguration = {
  refreshInterval: FIVE_MIN_MS,
  revalidateOnFocus: true,
  dedupingInterval: 60_000,         // 1 min dedupe (5min refresh)
  keepPreviousData: true,
};

const SWR_PROFILE_24H: SWRConfiguration = {
  refreshInterval: ONE_DAY_MS,
  revalidateOnFocus: false,         // do NOT revalidate on focus for 24h-cached data
  dedupingInterval: ONE_HOUR_MS,    // 1 hour dedupe (max SWR efficiency)
  keepPreviousData: true,
};

// 3 min profile reuses DASHBOARD_SWR_DEFAULTS (HIGH equivalent).

// ─── 4. Good Service score (5 min cadence) ──────────────────────────────────
export interface GoodServiceApiData {
  score: {
    orderFulfillment: number;
    deliveryQuality: number;
    customerSatisfaction: number;
    overall: number;
    grade: string;
    gradeLabel: string;
    gradeColor: string;
    tips: string[];
  };
  gradeSimulation: {
    currentGrade: string;
    nextGrade: string | null;
    gap: { salesAmount: number; salesCount: number; score: number } | null;
  };
  monthlySummary: {
    salesAmount: number;
    salesCount: number;
  };
}

interface GoodServiceApiResponse {
  success?: boolean;
  data?: GoodServiceApiData;
}

export function useGoodService(): {
  data: GoodServiceApiData | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate } = useSWR<GoodServiceApiResponse>(
    '/api/good-service',
    jsonFetcher,
    SWR_PROFILE_5MIN,
  );

  return {
    data: data?.success ? data?.data ?? null : null,
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ─── 5. DataLab Trend (24h cadence + period as part of SWR key) ─────────────
export interface DataLabTrendPoint {
  period: string;
  ratio: number;
}
export interface DataLabCategoryTrend {
  title: string;
  latestRatio: number;
  change: number;
  data: DataLabTrendPoint[];
}
export interface DataLabApiData {
  success: boolean;
  type: string;
  period: number;
  timeUnit: string;
  startDate: string;
  endDate: string;
  trends: DataLabCategoryTrend[];
  topRising: string[];
  topDecline: string[];
  cached?: boolean;
  error?: string;
  help?: string;
}

export function useDataLabTrend(period: number): {
  data: DataLabApiData | null;
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  refresh: () => void;
} {
  // SWR key includes the period so changing it re-fetches.
  const { data, isLoading, isValidating, mutate, error: swrError } = useSWR<DataLabApiData>(
    `/api/datalab?period=${period}`,
    jsonFetcher,
    SWR_PROFILE_24H,
  );

  // The /api/datalab endpoint embeds success/error inside the JSON body
  // even on HTTP 200, so we surface that here for the widget.
  const apiError = data && !data.success ? (data.error ?? 'Failed to fetch') : null;
  const networkError = swrError ? 'Network error' : null;

  return {
    data: data && data.success ? data : null,
    isLoading,
    isValidating,
    error: apiError ?? networkError,
    refresh: () => { void mutate(); },
  };
}

// ─── 6. Sourcing Recommend (24h cadence + setData for POST scan) ────────────
export interface SourcingWholesaleProduct {
  platform: string;
  productNo: string;
  name: string;
  supplyPrice: number;
  minOrderQty: number;
  url: string;
  // #326-B(2026-08-04): 이종상품 오염 의심 — 배제하지 않고 표시만 한다.
  priceOutlier?: boolean;
  // 2026-08-05: 부속품/소모품/호환용품 의심(본품이 아닐 가능성) — 웹앱에서도
  // 디스코드와 동일하게 경고를 표시하기 위한 필드(전 상품 공통 시스템).
  accessoryRisk?: boolean;
  // 트랙③(2026-08-07): 카테고리 전환 동음이의 의심(청소기→귀청소기 등).
  // 1단계(사전 매칭)만 있으면 'suspect', 2단계(대분류 대조) 도입 전까지는
  // 'confirmed'/'cleared'는 아직 안 옴 — 필드는 3값 다 받도록 넉넉히 잡는다.
  categoryMismatch?: 'suspect' | 'confirmed' | 'cleared' | null;
  categoryMismatchAxis?: string | null;
  categoryMismatchModifier?: string | null;
}

export interface SourcingOpportunityItem {
  keyword: string;
  category: string;
  monthlySearchVolume: number;
  competition: string;
  blueOceanScore: number;
  reason: string;
  topSellers: string[];
  aiInsight?: string;
  wholesaleMatches?: SourcingWholesaleProduct[];
  wholesalePlatforms?: string[];
  // SOURCING_NEGATIVE_MARGIN_ROOT_CAUSE(2026-08-04): avgPrice/estimatedMargin은
  // 이종상품 오염 위험으로 폐기됨(API가 더 이상 채우지 않음, 항상 0). 위젯 쪽도
  // 이 필드를 아예 참조하지 않는다 — 실측 공급가 범위만 정직하게 노출한다.
  supplyPriceRange?: { min: number; max: number };
  entryBarrierLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  entryBarrierScore?: number;
  entryBarrierBonus?: number;
  blueOceanBase?: number;
  uniqueSellersInTop?: number;
  // 트랙C-1(2026-08-05, SOURCING_NAKJEOM_PIPELINE): 낙점 상태 관리. GET db-full
  // 경로에서 채워진다 — 위젯이 상태 칩 표시·PATCH 대상 식별에 쓴다.
  recordId?: string;
  operatorStatus?: 'interested' | 'sourcing_started' | 'skipped' | null;
  // 렌즈 통일(2026-08-27, #295): sourcing-lenses.ts classifySourcingLenses()
  // 결과 — 위젯 배지(황금🏆·스테디📚 등)용. fresh scan에서만 채워짐(db 재구성
  // 경로는 다른 enrichment 필드처럼 생략될 수 있음).
  lensMatches?: { lens: string; emoji: string; label: string }[];
  redOceanWarning?: { emoji: string; label: string; reasons: string[] } | null;
}

export interface SourcingRecommendApiData {
  ok: boolean;
  cached?: boolean;
  date: string;
  trendSource: string;
  trendCategories: string[];
  opportunities: SourcingOpportunityItem[];
  aiSummary?: string;
  error?: string;
}

export function useSourcingRecommend(): {
  data: SourcingRecommendApiData | null;
  isLoading: boolean;
  isValidating: boolean;
  /** Replace the SWR cache entry without refetching (e.g. after POST scan). */
  setData: (next: SourcingRecommendApiData) => void;
  /**
   * 트랙C-1(SOURCING_NAKJEOM_PIPELINE): 낙점 상태 변경.
   * PATCH /api/sourcing-recommend/status 호출 + 낙관적 캐시 업데이트.
   * GET에 5분 in-memory 캐시가 있어 refresh는 stale할 수 있으므로, 해당
   * opportunity의 operatorStatus를 즉시 반영한다(revalidate:false).
   * best-effort(#82): PATCH가 실패해도 UI는 유지한다(다음 스캔 때 서버 정본
   * 으로 자연 정정). 반환값은 서버 저장 성공 여부.
   */
  setStatus: (
    keyword: string,
    status: 'interested' | 'sourcing_started' | 'skipped' | null,
    recordId?: string,
  ) => Promise<boolean>;
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate } = useSWR<SourcingRecommendApiData>(
    '/api/sourcing-recommend',
    jsonFetcher,
    SWR_PROFILE_24H,
  );

  const applyStatusToCache = (
    current: SourcingRecommendApiData | undefined,
    keyword: string,
    status: 'interested' | 'sourcing_started' | 'skipped' | null,
  ): SourcingRecommendApiData | undefined => {
    if (!current) return current;
    return {
      ...current,
      opportunities: current.opportunities.map((o) =>
        o.keyword === keyword ? { ...o, operatorStatus: status } : o,
      ),
    };
  };

  return {
    data: data && data.ok ? data : null,
    isLoading,
    isValidating,
    setData: (next) => { void mutate(next, { revalidate: false }); },
    setStatus: async (keyword, status, recordId) => {
      // 1. 낙관적 업데이트 — 화면에 즉시 반영(서버 캐시 stale 우회).
      void mutate(
        (current) => applyStatusToCache(current, keyword, status),
        { revalidate: false },
      );
      // 2. 서버 저장(best-effort). 실패해도 낙관적 상태는 유지한다.
      try {
        const res = await fetch('/api/sourcing-recommend/status', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyword, status, recordId }),
        });
        const json = await res.json().catch(() => ({ ok: false }));
        return res.ok && json?.ok === true;
      } catch {
        return false;
      }
    },
    refresh: () => { void mutate(); },
  };
}

// ─── 7. Review Growth (5 min cadence + refresh for POST/PUT) ────────────────
// Loose typing — the /api/review-growth response shape is owned by
// ReviewGrowthWidget. We pass it through unchanged so the widget keeps
// its own domain types.
type ReviewGrowthApiResponse = unknown;

export function useReviewGrowth<T = ReviewGrowthApiResponse>(): {
  data: T | null;
  isLoading: boolean;
  isValidating: boolean;
  /** Force a re-fetch (use after POST/PUT to /api/review-growth). */
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate } = useSWR<T>(
    '/api/review-growth',
    jsonFetcher,
    SWR_PROFILE_5MIN,
  );

  return {
    data: data ?? null,
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ─── 8. Upload Readiness (60s cadence — DRAFT churn is high) ────────────────
// Reuses the existing /api/products?status=DRAFT contract. The widget
// continues to own its Map<string, number> optimistic-score cache; this
// hook only replaces the raw fetch + state plumbing.
type UploadReadinessApiResponse = unknown;

export function useUploadReadiness<T = UploadReadinessApiResponse>(options?: {
  enabled?: boolean;
}): {
  data: T | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: () => void;
} {
  const enabled = options?.enabled ?? true;
  const key = enabled ? '/api/products?status=DRAFT&limit=200' : null;

  const { data, isLoading, isValidating, mutate } = useSWR<T>(
    key,
    jsonFetcher,
    DASHBOARD_SWR_DEFAULTS,        // 3 min, same as Profitability/Sidebar
  );

  return {
    data: data ?? null,
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ============================================================================
// WORKFLOW REDESIGN Part A2 (2026-05-04) — Competition + Lifecycle hooks
// Two more dashboard widgets migrate from inline fetch to shared SWR layer.
//   - Competition Monitor : 5 min cadence (price snapshots — moderate freshness)
//   - Product Lifecycle   : 60s cadence (DRAFT churn equivalent — high freshness)
// Both expose refresh() so the existing manual scan / reload buttons keep
// working without behavior change.
// ============================================================================

// ─── 10. Competition Monitor (5 min cadence) ────────────────────────────────
// The /api/competition route serves both GET (snapshot list) and POST (full
// scan). The widget calls refresh() after a successful POST to immediately
// reflect the freshly scanned data.
//
// Loose typing — the API response shape is owned by CompetitionMonitorWidget.
// We pass it through unchanged so the widget keeps its own domain types.
type CompetitionApiResponse = unknown;

export function useCompetitionMonitor<T = CompetitionApiResponse>(): {
  data: T | null;
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  /** Force a re-fetch (use after POST /api/competition). */
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate, error: swrError } = useSWR<T>(
    '/api/competition',
    jsonFetcher,
    SWR_PROFILE_5MIN,
  );

  // Surface network error as a string for the widget's existing error UI.
  const networkError = swrError ? 'Network error' : null;

  return {
    data: data ?? null,
    isLoading,
    isValidating,
    error: networkError,
    refresh: () => { void mutate(); },
  };
}

// ─── 11. Product Lifecycle (60s cadence — DRAFT churn equivalent) ───────────
// The /api/product-lifecycle route serves stage distribution + per-product
// zombie risk. 60s matches the Sidebar / Profitability / DRAFT readiness
// cadence so the dashboard's "freshness floor" is uniform.
type ProductLifecycleApiResponse = unknown;

export function useProductLifecycle<T = ProductLifecycleApiResponse>(): {
  data: T | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate } = useSWR<T>(
    '/api/product-lifecycle',
    jsonFetcher,
    DASHBOARD_SWR_DEFAULTS,
  );

  return {
    data: data ?? null,
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ─── 9. Dashboard Stats (workflow redesign Part A1a — 60s cadence) ──────────
// Replaces the inline `loadStats` fetch in src/app/dashboard/page.tsx so the
// dashboard parent (which feeds props to four child widgets) participates in
// the same SWR layer as Sidebar / Profitability / GoodService etc.
//
// Response contract: matches /api/dashboard/stats?period=all summary block.
// All numeric fields are optional in the API response; the hook returns the
// raw shape so the dashboard page can read fields with optional chaining.

export interface DashboardStatsApiData {
  totalProducts?: number;
  activeProducts?: number;
  outOfStockProducts?: number;
  /** 처분 조치가 필요한 상품 수(#290). status가 아니라 판정 기준이라
   *  공급처 단절(status=ACTIVE) 상품도 포함된다 — outOfStockProducts와 다르다. */
  dispositionPending?: number;
  /** P4-LEDGER: Today's Garden status lines (garden-ledger.ts). null = that count failed to load. */
  gardenLedger?: {
    supplierOut: number | null;
    saleEnded: number | null;
    closedSource: number | null;
    optionPartial: number | null;
    backupSupplier: number | null;
    tidySuggest: number | null;
  };
  /** P4.6: Tonight's Garden card values (today-close.server.ts). null = that value failed to load. */
  todayClose?: {
    date: string;
    salesToday: number | null;
    salesSameWeekdayLastWeek: number | null;
    ordersToday: number | null;
    firstOrderAt: string | null;
    shippedToday: number | null;
    ordersToShipToday: number | null;
    decisionsPending: number | null;
    rescuedToday: number | null;
    tomorrow: Array<{ key: 'toShip' | 'substitute' | 'marginWarn'; count: number }>;
  };
  /** P4.4: values for the garden's special lines (garden-signals.server.ts). */
  gardenSignals?: {
    ordersLifetime: number | null;
    ordersToday: number | null;
    milestoneToday: boolean | null;
    firstOrderToday: boolean | null;
    allShippedToday: boolean | null;
    weekRevenue: { thisWeek: number; lastWeekSameSpan: number; ahead: boolean } | null;
    savedBySubstituteToday: number | null;
    dispositionZero: boolean;
  };
  draftProducts?: number;
  inactiveProducts?: number;
  avgScore?: number;
  totalRevenue?: number;
  period?: string;
  sourcingCount?: number;
  zombieCount?: number;
  // ORDER-QUEUE-1 (#195): order-processing nudge counts (read-only)
  ordersToShip?: number;
  ordersClaim?: number;
  ordersCancelRequested?: number;
  ordersReturnRequested?: number;
  todayOrderCount?: number;
  todayRevenue?: number;
  todayPaidAmount?: number;
  naverApiReady?: boolean;
  // NAVER-APP-1 (#62/#160): honest live-order status. 'app_status_invalid' means the
  // Naver Commerce app needs an operator console action; the message is user-facing.
  naverOrderStatus?: 'ok' | 'app_status_invalid' | 'unavailable';
  naverOrderMessage?: string;
  // Legacy aliases — preserved for parity with the existing dashboard page
  readyProducts?: number;
  avgAiScore?: number;
}

interface DashboardStatsApiResponse {
  success?: boolean;
  data?: {
    summary?: DashboardStatsApiData;
  };
}

/**
 * Fetch dashboard summary stats with the standard 60s SWR cadence.
 * The period query param is fixed at 'all' to match the existing
 * dashboard contract; pass options.period to override if needed.
 */
export function useDashboardStats(options?: {
  /** Period filter for the stats API. Default: 'all'. */
  period?: 'all' | '7d' | '30d' | '90d';
  /** Skip the SWR fetch entirely (rare — kept for symmetry with useProductsList). */
  enabled?: boolean;
}): {
  data: DashboardStatsApiData | null;
  isLoading: boolean;
  isValidating: boolean;
  refresh: () => void;
} {
  const enabled = options?.enabled ?? true;
  const period  = options?.period ?? 'all';
  const key = enabled ? `/api/dashboard/stats?period=${period}` : null;

  const { data, isLoading, isValidating, mutate } = useSWR<DashboardStatsApiResponse>(
    key,
    jsonFetcher,
    DASHBOARD_STATS_SWR,
  );

  const summary = data?.success ? data?.data?.summary ?? null : null;

  return {
    data: summary,
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ============================================================================
// WORKFLOW REDESIGN Part A3-1 (2026-05-05) — Confirmation Pending hook
// Surfaces orders eligible for a purchase-confirmation reminder
// (DELIVERED in [D+3, D+5] window) + Solapi activation status so the
// dashboard widget can render either a live preview or a stat-only view
// without a second round-trip.
//   - Confirmation Pending : 5 min cadence (D+N is day-granular, fast enough)
// ============================================================================

// ─── 12. Confirmation Pending (5 min cadence) ───────────────────────────────
// Loose typing — the response shape is owned by ConfirmationReminderWidget.
// The widget consumes both `orders` and `solapi` blocks from a single
// SWR fetch (see /api/orders/confirmation-pending route handler).
type ConfirmationPendingApiResponse = unknown;

export function useConfirmationPending<T = ConfirmationPendingApiResponse>(): {
  data: T | null;
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  /** Force a re-fetch (use after manual scan or alimtalk send). */
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate, error: swrError } = useSWR<T>(
    '/api/orders/confirmation-pending',
    jsonFetcher,
    SWR_PROFILE_5MIN,
  );

  const networkError = swrError ? 'Network error' : null;

  return {
    data: data ?? null,
    isLoading,
    isValidating,
    error: networkError,
    refresh: () => { void mutate(); },
  };
}

// ============================================================================
// WORKFLOW REDESIGN Part A3-2 (2026-05-05) — Event Timeline hook
// Surfaces the most recent ProductEvent records (OOS, PRICE_CHANGE,
// SCORE_DROP, STATUS_CHANGE) for the dashboard event feed widget.
// Migrates EventTimeline.tsx from inline fetch + useEffect to the shared
// SWR layer so the dashboard's freshness contract stays uniform.
//   - Event Timeline : 5 min cadence (events are append-only and the
//     dashboard does not need sub-minute precision for this surface).
// ============================================================================

// ─── 13. Event Timeline (5 min cadence) ─────────────────────────────────
// Strict typing here mirrors the widget's previous local ProductEvent
// interface so EventTimeline.tsx can drop the duplicate definition.
// productName is intentionally `string | null` to match the API enrichment
// (returns null when the parent product has been deleted).

export interface ProductEventApiItem {
  id: string;
  productId: string;
  type: string;
  oldValue?: string | null;
  newValue?: string | null;
  note?: string | null;
  createdAt: string;
  productName?: string | null;
}

interface EventTimelineApiResponse {
  success?: boolean;
  events?: ProductEventApiItem[];
}

export function useEventTimeline(): {
  events: ProductEventApiItem[];
  isLoading: boolean;
  isValidating: boolean;
  /** Force a re-fetch (use after a manual refresh button click). */
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate } = useSWR<EventTimelineApiResponse>(
    '/api/events/recent',
    jsonFetcher,
    SWR_PROFILE_5MIN,
  );

  return {
    events: data?.success ? data.events ?? [] : [],
    isLoading,
    isValidating,
    refresh: () => { void mutate(); },
  };
}

// ============================================================================
// PART A3-3a (2026-05-05) — Naver SEO Products hook
// ============================================================================
// Surfaces the products listing for the SEO trainer page (/naver-seo).
// Migrates naver-seo/page.tsx from inline fetch + useEffect to the shared
// SWR layer with dynamic SWR keys driven by user-controlled filter/search.
// SWR's key-as-dependency contract removes the need for a manual
// useEffect([filter, searchQuery]) refetch trigger.
// Cadence: 3 min (DASHBOARD_SWR_DEFAULTS) — SEO score editing is interactive
// and the user expects fresh data after AI generation / bulk edit actions.
// ============================================================================

// ─── 14. Naver SEO Products (60s cadence, dynamic key) ──────────────────────
// Strict typing mirrors the page's local Product interface so naver-seo/page.tsx
// can drop the duplicate definition. Optional/nullable fields preserved exactly
// as the API serializes them in /api/naver-seo/products/route.ts.

export interface NaverSeoProductApiItem {
  id: string;
  name: string;
  sku?: string;
  mainImage: string | null;
  salePrice: number;
  naverCategoryCode?: string | null;
  naver_title: string | null;
  naver_keywords: string | null;
  naver_description: string | null;
  naver_brand: string | null;
  naver_origin: string | null;
  naver_material: string | null;
  naver_color: string | null;
  naver_size: string | null;
  naver_care_instructions: string | null;
  supplierName?: string | null;
  seoScore: number;
  seoDetail?: {
    categoryScore: number;
    titleScore: number;
    attributeScore: number;
    keywordScore: number;
    imageScore: number;
  };
  suggestions: string[];
  needsImprovement: boolean;
  keywordCount: number;
  imageCount: number;
}

interface NaverSeoProductsApiResponse {
  success?: boolean;
  products?: NaverSeoProductApiItem[];
  total?: number;
  error?: string;
}

export function useNaverSeoProducts(options?: {
  /** Filter band: 'all' | 'perfect' | 'good' | 'fair' | 'poor'. Default 'all'. */
  filter?: string;
  /** Free-text search across name/sku/keywords. */
  searchQuery?: string;
  /** Preset comma-separated product ids (deep-link from /products bulk menu). */
  presetIds?: string;
}): {
  products: NaverSeoProductApiItem[];
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  /** Force a re-fetch (use after AI generation / bulk edit). */
  refresh: () => void;
} {
  const filter = options?.filter ?? 'all';
  const searchQuery = options?.searchQuery ?? '';
  const presetIds = options?.presetIds ?? '';

  // Build SWR key — same params shape as the original fetchProducts() in
  // naver-seo/page.tsx so server-side filtering remains identical.
  const params = new URLSearchParams();
  if (filter !== 'all') params.append('filter', filter);
  if (searchQuery) params.append('search', searchQuery);
  if (presetIds) params.append('ids', presetIds);
  const queryStr = params.toString();
  const key = queryStr ? `/api/naver-seo/products?${queryStr}` : '/api/naver-seo/products';

  const { data, isLoading, isValidating, mutate, error: swrError } = useSWR<NaverSeoProductsApiResponse>(
    key,
    jsonFetcher,
    DASHBOARD_SWR_DEFAULTS,
  );

  const errorMsg: string | null = swrError
    ? (swrError instanceof Error ? swrError.message : 'Unknown error')
    : (data && data.success === false && data.error)
      ? data.error
      : null;

  return {
    products: data?.success && Array.isArray(data?.products) ? data.products : [],
    isLoading,
    isValidating,
    error: errorMsg,
    refresh: () => { void mutate(); },
  };
}

// ============================================================================
// WORKFLOW REDESIGN Part A3-4a (2026-05-05) — Month Review Pending hook
// Surfaces orders eligible for a one-month-use review reminder
// (COMPLETED in [D+28, D+32] window) + Solapi activation status so the
// dashboard widget can render either a live preview or a stat-only view
// without a second round-trip.
//
// Cadence: 5 min (SWR_PROFILE_5MIN) — D+N is day-granular; matches the
// confirmation-pending hook so the two-stage review pipeline shares the
// same freshness contract.
// ============================================================================

// ─── 15. Month Review Pending (5 min cadence) ───────────────────────────────
// Loose typing — the response shape is owned by MonthReviewWidget (A3-4b).
// The widget consumes both `orders` and `solapi` blocks from a single
// SWR fetch (see /api/orders/month-review-pending route handler).
type MonthReviewPendingApiResponse = unknown;

export function useMonthReviewPending<T = MonthReviewPendingApiResponse>(): {
  data: T | null;
  isLoading: boolean;
  isValidating: boolean;
  error: string | null;
  /** Force a re-fetch (use after manual scan or alimtalk send). */
  refresh: () => void;
} {
  const { data, isLoading, isValidating, mutate, error: swrError } = useSWR<T>(
    '/api/orders/month-review-pending',
    jsonFetcher,
    SWR_PROFILE_5MIN,
  );

  const networkError = swrError ? 'Network error' : null;

  return {
    data: data ?? null,
    isLoading,
    isValidating,
    error: networkError,
    refresh: () => { void mutate(); },
  };
}
