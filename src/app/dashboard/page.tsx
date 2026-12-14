'use client';
// Dashboard — KKOTIUM v9 (2026-07-09 DECLUTTER-IA-REAUDIT)
//
// 권위 docs/design/DASHBOARD_DECLUTTER_IA_REAUDIT_2026-07-09.md (원칙 #232).
// Command-post 6 청크 재편 — 27+ 위젯을 지휘소 6개로 축약, 분석은 /market ·
// 성장은 /growth · 관제탑은 /control 전용 페이지로 이동.
//
// 시선 흐름 (Z/F pattern):
//   [상단 얇은 경보] NaverHealthBanner (조건부·정상 시 self-hide)
//   ─────
//   [Zone 1 · 히어로 60/40]
//     좌 60%: TodayQueue (오늘 할 일 — OrderNudge/Confirmation/DailyPlan 병합)
//     우 40%: KpiStrip (핵심지표 4 — 매출/주문/정산/품절)
//   ─────
//   [Zone 2 · 3열 요약 균등]
//     상품 건강 요약 | 받은 편지함 요약 | 관제탑 요약
//   ─────
//   [Zone 3 · 접힘 (기본 접힘)]
//     더보기 = 파이프라인 + 빠른 작업 + 활동 타임라인 + 좀비 부활소
//
// 대시보드에서 제거된 위젯 (전용 페이지로 이동 또는 병합·요약):
//   - /market   : Competition · CompetitorRadar · MarketTrend · PriceMovement
//                 · DataLab · GoldenWindow
//   - /growth   : Sourcing · SupplierGarden · ReviewGrowth · ProductLifecycle
//                 · UploadReadiness
//   - /control  : PublishControlTower · ControlTowerMatrix (요약 카드만 유지)
//   - 병합     : OrderProcessingNudge/ConfirmationReminder/DailyPlan → TodayQueue
//   - 병합     : LowStock/Profitability/HealthCombined → ProductHealthSummaryCard
//   - 요약     : ParetoInbox → InboxSummaryCard
//   - 제거     : KkottiBriefingWidget/KkottiWidget 상시 노출 (#228 — 마스코트는
//                TodayQueue empty state에서만).
//
// Backward-compat exports (다른 페이지에서 재사용):
//   - DashboardProduct : /market · /growth 페이지 · UploadReadinessWidget import 소스
//   - normalizeProducts: 동일

import { useMemo, useCallback } from 'react';
import NaverHealthBanner from '@/components/dashboard/NaverHealthBanner';
import EventTimeline from '@/components/dashboard/EventTimeline';
import CollapsibleSection from '@/components/dashboard/layout/CollapsibleSection';
import ZombieReactivationCard from '@/components/dashboard/cards/ZombieReactivationCard';
import ProductHealthSummaryCard from '@/components/dashboard/cards/ProductHealthSummaryCard';
import InboxSummaryCard from '@/components/dashboard/cards/InboxSummaryCard';
import ControlTowerSummaryCard from '@/components/dashboard/cards/ControlTowerSummaryCard';
import PublishCompletionNudgeCard from '@/components/dashboard/cards/PublishCompletionNudgeCard';
import { SystemHealthCard } from '@/components/dashboard/SystemHealthCard';
import BundleBurdenLine from '@/components/dashboard/BundleBurdenLine';
import TonightCard from '@/components/garden-scene/TonightCard';
import GardenScene from '@/components/garden-scene/GardenScene';
import GardenDesk, { GardenStrip, StartButton } from '@/components/garden-scene/GardenDesk';
import gardenStrings from '@/components/garden-scene/garden-scene.strings.ko.json';
import {
  useProductsList,
  useDashboardStats,
} from '@/lib/hooks/useDashboardData';
import { normalizeProducts } from '@/lib/dashboard-product';

// Shared shape + normalizer live in @/lib/dashboard-product (Next.js App
// Router forbids non-page value exports from a page.tsx file).

// D1 Phase 3 (2026-12-13): photo garden + desk replace the hero (TodayQueue,
// KpiStrip), the pipeline card, quick actions and the dedicated-page box. Their
// data and links live on in the desk: five list = TodayQueue rule, ledger =
// KpiStrip values + pipeline counts, drawers = quick actions + page links.
// System health, the summary triplet and the folded extras stay below.

export default function DashboardPage() {
  const {
    rawProducts,
    isLoading: productsLoading,
    refresh: refreshProducts,
  } = useProductsList({ limit: 200 });

  const products = useMemo(
    () => (rawProducts ? normalizeProducts(rawProducts as unknown[]) : []),
    [rawProducts],
  );

  const {
    data: stats,
    isLoading: statsLoading,
    refresh: refreshStats,
  } = useDashboardStats({ period: 'all' });

  const handleRefresh = useCallback(() => {
    refreshStats();
    refreshProducts();
  }, [refreshStats, refreshProducts]);

  const isRefreshing = statsLoading || productsLoading;

  return (
    <div className="gd-dash">
      <h1 className="sr-only">{gardenStrings.desk.title}</h1>

      <TonightCard />
      <section className="gd-hero" aria-label={gardenStrings.garden.aria}>
        <GardenScene />
        <StartButton />
      </section>

      <div className="gd-cut" aria-hidden="true" />
      <GardenStrip />
      <div className="gd-cut" aria-hidden="true" />

      <div className="gd-desk-wrap">
        <NaverHealthBanner />
        <GardenDesk onRefresh={handleRefresh} refreshing={isRefreshing} />

        <div className="gd-dash__more">
          <BundleBurdenLine />
          <SystemHealthCard />
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 16,
            }}
          >
            <ProductHealthSummaryCard />
            <InboxSummaryCard />
            <ControlTowerSummaryCard />
          </div>
          <CollapsibleSection
            section="more"
            variant="cowgirl"
            subtitle={gardenStrings.desk.more}
            defaultCollapsed
          >
            <div className="space-y-4">
              <PublishCompletionNudgeCard products={products} loading={productsLoading} />
              <ZombieReactivationCard
                zombieCount={stats?.zombieCount ?? 0}
                activeCount={stats?.activeProducts ?? 0}
                loading={statsLoading}
              />
              <EventTimeline />
            </div>
          </CollapsibleSection>
        </div>
      </div>
    </div>
  );
}
