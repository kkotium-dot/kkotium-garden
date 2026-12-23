'use client';
// D1 Phase 2 — Kkotti status (handoff section 2, priority table).
// Surfacing only: every number comes from an existing endpoint and an
// existing rule. No new judgement is made here.
//   1 gate   : /api/system-health items with status 'failed' (control tower state)
//   2 orders : /api/dashboard/stats ordersToShip (paid, waiting to ship)
//   3 today  : TodayQueue rule = ship + claim + disposition + control-tower risk
//   4 prices : /api/products/price-review?summary=1 counts.total
//   5 quiet  : none of the above

import useSWR from 'swr';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { POLL_INTERVAL_MS } from '@/lib/polling';

export type KkottiLevel = 'gate' | 'orders' | 'today' | 'prices' | 'quiet';

export interface KkottiStatus {
  level: KkottiLevel;
  count: number;
  /** Stable id for "show once": level plus count. */
  id: string;
  ready: boolean;
}

interface HealthResponse {
  items?: { status?: string }[];
}
interface MatrixResponse {
  success?: boolean;
  counts?: { risk?: number };
}
interface PriceReviewResponse {
  success?: boolean;
  counts?: { total?: number };
}

const fetcher = <T,>(url: string): Promise<T> =>
  fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? (r.json() as Promise<T>) : ({} as T)));

export function useKkottiStatus(): KkottiStatus {
  const { data: stats } = useDashboardStats({ period: 'all' });
  const { data: health } = useSWR<HealthResponse>('/api/system-health', fetcher, {
    refreshInterval: POLL_INTERVAL_MS,
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
  });
  const { data: matrix } = useSWR<MatrixResponse>('/api/products/asset-jobs-matrix', fetcher, {
    refreshInterval: POLL_INTERVAL_MS,
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
    keepPreviousData: true,
  });
  const { data: price } = useSWR<PriceReviewResponse>('/api/products/price-review?summary=1', fetcher, {
    refreshInterval: 300_000,
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
    keepPreviousData: true,
  });

  const failed = (health?.items ?? []).filter((i) => i.status === 'failed').length;
  const ship = stats?.ordersToShip ?? 0;
  const claim = stats?.ordersClaim ?? 0;
  const oos = stats?.dispositionPending ?? stats?.outOfStockProducts ?? 0;
  const risk = matrix?.success ? matrix.counts?.risk ?? 0 : 0;
  const today = ship + claim + oos + risk;
  const prices = price?.success ? price.counts?.total ?? 0 : 0;

  const ready = stats !== null || health !== undefined;
  let level: KkottiLevel = 'quiet';
  let count = 0;
  if (failed > 0) { level = 'gate'; count = failed; }
  else if (ship > 0) { level = 'orders'; count = ship; }
  else if (today > 0) { level = 'today'; count = today; }
  else if (prices > 0) { level = 'prices'; count = prices; }

  return { level, count, id: `${level}:${count}`, ready };
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Spells a count for the hand font, which has no digits. */
export function countWord(n: number): string {
  if (n < 0) return 'some';
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
  return 'so many';
}
