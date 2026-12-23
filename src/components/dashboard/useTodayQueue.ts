'use client';
// Today queue rule, shared by TodayQueue and the D1 desk (GardenTodayFive).
// Moved verbatim out of TodayQueue.tsx so both surfaces read one rule:
// same SWR keys, same counts, same priority order, same deep links.

import useSWR from 'swr';
import { Truck, RotateCcw, PackageX, Wrench, BadgePercent } from 'lucide-react';
import strings from './TodayQueue.strings.ko.json';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { POLL_INTERVAL_MS } from '@/lib/polling';

// Control-tower matrix counts — reuses the exact SWR key the matrix widget
// already mounts on this page, so this is a cache read (no extra request).
interface MatrixCountsResponse {
  success?: boolean;
  counts?: { risk?: number; attention?: number; caution?: number; ok?: number; none?: number };
}
const matrixFetcher = (url: string): Promise<MatrixCountsResponse> =>
  fetch(url).then((r) => r.json());

// PRICE-REVIEW (2026-12-13): price review counts (app DB read only).
interface PriceReviewSummary {
  success?: boolean;
  counts?: { total?: number; warn?: number; suggest?: number; supplyUp?: number };
}

export interface QueueItem {
  key: 'ship' | 'claim' | 'oos' | 'intervention' | 'priceReview';
  icon: typeof Truck;
  label: string;
  hint: string;
  count: number;
  href: string;
  // Semantic tone — red only for real-urgency items (research checklist ④).
  color: string;
  bg: string;
  border: string;
}

export function useTodayQueue(): { allItems: QueueItem[]; items: QueueItem[]; total: number; prWarn: number } {
  const { data: stats } = useDashboardStats({ period: 'all' });
  const { data: matrix } = useSWR<MatrixCountsResponse>(
    '/api/products/asset-jobs-matrix',
    matrixFetcher,
    { refreshInterval: POLL_INTERVAL_MS, revalidateOnFocus: true, dedupingInterval: 10_000, keepPreviousData: true },
  );
  const { data: priceReview } = useSWR<PriceReviewSummary>(
    '/api/products/price-review?summary=1',
    matrixFetcher as (url: string) => Promise<PriceReviewSummary>,
    { refreshInterval: 300_000, revalidateOnFocus: false, dedupingInterval: 60_000, keepPreviousData: true },
  );

  const shipCount   = stats?.ordersToShip ?? 0;
  const claimCount  = stats?.ordersClaim ?? 0;
  // #290/#278: count by judgement, not status. A product whose supplier is
  // gone stays ACTIVE and drops out of outOfStockProducts, yet it is the most
  // urgent disposition. The server applies the queue rule; the status count
  // stays as a fallback for older API responses (#82).
  const oosCount    = stats?.dispositionPending ?? stats?.outOfStockProducts ?? 0;
  // Intervention = products blocked and waiting on the operator (risk tier).
  const riskCount   = matrix?.success ? (matrix.counts?.risk ?? 0) : 0;
  // PRICE-REVIEW: products under the margin target. Red when any is a warning
  // (margin < floor or profit per order < minimum), pink otherwise.
  const prTotal     = priceReview?.success ? (priceReview.counts?.total ?? 0) : 0;
  const prWarn      = priceReview?.success ? (priceReview.counts?.warn ?? 0) : 0;

  // Priority order — most time-critical first.
  const allItems: QueueItem[] = [
    {
      key: 'ship', icon: Truck,
      label: strings.items.ship.label, hint: strings.items.ship.hint,
      count: shipCount, href: '/orders?status=PAID',
      color: 'var(--danger)', bg: 'var(--danger-bg)', border: 'var(--danger)',
    },
    {
      key: 'claim', icon: RotateCcw,
      label: strings.items.claim.label, hint: strings.items.claim.hint,
      count: claimCount, href: '/orders',
      color: 'var(--danger)', bg: 'var(--danger-bg)', border: 'var(--danger)',
    },
    {
      key: 'oos', icon: PackageX,
      label: strings.items.oos.label, hint: strings.items.oos.hint,
      // Sold out or cut off is a disposition question, not a revival one:
      // send it to the disposition queue (#285, match action to screen).
      count: oosCount, href: '/products/out-of-stock',
      color: 'var(--danger)', bg: 'var(--danger-bg)', border: 'var(--danger)',
    },
    {
      key: 'intervention', icon: Wrench,
      label: strings.items.intervention.label, hint: strings.items.intervention.hint,
      count: riskCount, href: '/studio',
      color: 'var(--info)', bg: 'var(--info-bg)', border: 'var(--info)',
    },
    {
      key: 'priceReview', icon: BadgePercent,
      label: strings.items.priceReview.label,
      hint: prWarn > 0
        ? strings.items.priceReview.hintWarn.replace('{warn}', String(prWarn))
        : strings.items.priceReview.hint,
      count: prTotal, href: '/products/price-review',
      color: prWarn > 0 ? 'var(--danger)' : '#E0457B',
      bg: prWarn > 0 ? 'var(--danger-bg)' : '#FFF0F5',
      border: prWarn > 0 ? 'var(--danger)' : '#F7B6CC',
    },
  ];
  const items = allItems.filter((i) => i.count > 0);
  const total = items.reduce((sum, i) => sum + i.count, 0);
  return { allItems, items, total, prWarn };
}
