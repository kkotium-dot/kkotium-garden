// src/app/api/cron/daily/route.ts
// Unified daily cron — runs at 08:00 KST (23:00 UTC previous day)
// Triggers: daily recommendation, OOS detection, score drop detection, Naver sync
// All Discord channels fire from this single endpoint

import { naverImportNote } from '@/lib/cron/naver-import-note';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  sendDiscord,
  buildScoreDropEmbed,
  buildPublishReadyAlert,
  buildRevivalAlert,
  buildZombieAlert,
  buildZombieDetectedAlert,
  buildMarginWarnAlert,
  getSeasonContext,
  GRADE_EMOJI,
} from '@/lib/discord';
import { refreshCategoryTrendCache } from '@/lib/naver/category-trend-cache';
import { scoreProduct, computeOpsDigestSignals, computeRecommendation } from '@/lib/notifications/daily-signals';
import { withCronLogging } from '@/lib/cron/with-logging';
import { syncNaverOrders } from '@/lib/naver/order-sync';
import { createStepBudget } from '@/lib/cron/step-budget';
import { runStockOutAlertCheck } from '@/lib/cron/stock-alert-check';
import { runDailyNaverImport } from '@/lib/products/import-naver';
import { loadPriceReview } from '@/lib/products/price-review.server';
import { runShippingDriftCheck } from '@/lib/shipping/shipping-drift.server';

export const dynamic = 'force-dynamic';
// #333 후속 — 8단계 순차 실행(외부 API 다수)이 Hobby 기본 10초를 초과해
// E-7 도달 전 강제종료되던 것이 미발송 근본원인이었다. E-7은 별도 크론
// (sourcing-daily)으로 분리했지만 나머지 단계도 여전히 무겁다.
export const maxDuration = 60;

// All steps together stop here, so the response and the cron_invocation_log
// update happen before maxDuration.
const TOTAL_BUDGET_MS = 48_000;
// Time budget for the store-import step (E): leaves the later steps (order
// sync, recommendations) room inside maxDuration.
const NAVER_IMPORT_BUDGET_MS = 15_000;
// PAR-1: store sample for the shipping drift check (about 16 GETs at 2 RPS).
const SHIPPING_DRIFT_BUDGET_MS = 8_000;
// DAILY-SYNC-BUDGET: the 24h order sync gets at most 20s; past that it is
// recorded as naverSyncError and the later steps still run.
const ORDER_SYNC_BUDGET_MS = 20_000;

// ── Auth guard ──────────────────────────────────────────────────────────────
function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // dev mode: no secret = open
  const auth = req.headers.get('authorization');
  return auth === `Bearer ${secret}`;
}

// ── Main handler ────────────────────────────────────────────────────────────
export const GET = withCronLogging('/api/cron/daily', async (req: NextRequest) => {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const results: Record<string, unknown> = {};
  const step = createStepBudget(TOTAL_BUDGET_MS);

  try {
    // Fetch all non-inactive products
    const products = await step.run('products', 10_000, () => prisma.product.findMany({
      where: { status: { not: 'INACTIVE' } },
      include: { supplier: { select: { name: true, id: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 300,
    }));

    // ── 0. (removed 2026-12-10, I / #409) ─────────────────────────────
    // B-4 auto-suspend used to PUT statusType=SUSPENSION on Naver for products
    // with store stock 0 (behind NAVER_AUTOSUSPEND_ENABLED). Rule #409: the app
    // never changes store status by itself — it shows the state and the
    // operator applies it (preview -> GO). The read-only variant was dropped
    // too: it needed one Naver GET per product, which timed out this cron on
    // 12-10. NAVER_AUTOSUSPEND_ENABLED is no longer read anywhere.

    // ── 0.5 E: Naver store import + orphan marking (2026-12-10) ──────────
    // Products added in the store (Excel / store center) get linked to the app
    // the next morning; products deleted in the store are marked
    // naver_status_type='DELETED' (restored if they reappear). Bulk list
    // search only (4 calls for ~400 products) + one GET per NEW product,
    // capped per run and by the time budget. App DB only, no Naver write.
    try {
      // +2s: the import stops itself at its deadline; the step cap is for a hung call.
      results.naverImport = await step.run('naverImport', NAVER_IMPORT_BUDGET_MS + 2_000,
        (ms) => runDailyNaverImport({ deadline: Date.now() + Math.min(ms, NAVER_IMPORT_BUDGET_MS) }));
    } catch (e) {
      results.naverImport = { error: e instanceof Error ? e.message.slice(0, 100) : String(e) };
    }

    // ── 1. OOS detection ──────────────────────────────────────────────────
    // #293/#290 — status만 보면 **공급처가 끊긴 상품이 알림에서 통째로 빠진다.**
    // 그런 상품은 앱 status가 ACTIVE로 남기 때문. 디스코드는 운영자가 앱을
    // 열지 않아도 받는 유일한 채널이라, 여기서 누락되면 아예 모르고 지나간다.
    // 화면(대기함·대시보드)과 같은 판정을 써서 앱이 한 목소리를 내게 한다(#62).
    // 실제 판정 + substitute_info 연결 + 발송 로직은 cron/stock-alert-pm과
    // 공유하는 src/lib/cron/stock-alert-check.ts로 뽑혀 있다(B15).
    try {
      results.stockAlert = await step.run('stockAlert', 8_000, () => runStockOutAlertCheck(products));
    } catch (e) {
      results.stockAlertError = e instanceof Error ? e.message.slice(0, 100) : String(e);
    }

    // ── 2. Score drop detection ───────────────────────────────────────────
    // Compare current honey score vs stored aiScore (previous snapshot)
    try {
      await step.run('scoreDrop', 6_000, async () => {
        const scoreDrops: {
          productId: string;
          productName: string;
          sku: string;
          oldScore: number;
          newScore: number;
          dropAmt: number;
          reason: string;
        }[] = [];

        for (const p of products) {
          if (p.aiScore === null || p.aiScore === undefined) continue;
          const current = scoreProduct(p);
          const drop = p.aiScore - current.total;
          if (drop >= 20) {
            scoreDrops.push({
              productId:   p.id,
              productName: p.name,
              sku:         p.sku,
              oldScore:    p.aiScore,
              newScore:    current.total,
              dropAmt:     drop,
              reason:      current.warnings.slice(0, 2).join(' / ') || 'Score recalculation',
            });

            // Record event
            const existing = await prisma.productEvent.findFirst({
              where: {
                productId: p.id,
                type: 'SCORE_DROP',
                createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
              },
            });
            if (!existing) {
              await prisma.productEvent.create({
                data: {
                  productId: p.id,
                  type:      'SCORE_DROP',
                  oldValue:  String(p.aiScore),
                  newValue:  String(current.total),
                  note:      `Drop: ${drop}pts`,
                },
              });
            }
          }
        }

        if (scoreDrops.length > 0) {
          const dropResult = await sendDiscord(
            'KKOTTI_SCORE',
            '',
            [buildScoreDropEmbed({ drops: scoreDrops })]
          );
          results.scoreDropAlert = { sent: dropResult.ok, count: scoreDrops.length };
        } else {
          results.scoreDropAlert = { sent: false, count: 0, reason: 'no score drops >= 20pts' };
        }
      });
    } catch (e) {
      results.scoreDropAlertError = e instanceof Error ? e.message.slice(0, 100) : String(e);
    }

    // ── 2.5 Operational-event digest (#250 §2) ────────────────────────────
    // Reuse the already-loaded `products` — one morning digest per signal set,
    // routed by the repurposed channels. Green (digest) tier for standing sets;
    // margin loss fires red (realtime). Reuses existing pure helpers only.
    try {
      await step.run('opsDigest', 10_000, async () => {
        // 튜닝 필요도 지수 (#256 P4) — 좀비 판정을 getReactivationReason의
        // long_inactive 단일 신호에서 품절+실적/마진위기/성장여력/악성재고 복합
        // 지수로 교체(#252 재사용: revival-score/honey-score/name-diagnosis/
        // category-trend-cache/SupplierStockProfile 배치 로더).
        const { publishReady, revival, zombie, zombieDetected, marginWarn } =
          await computeOpsDigestSignals(products as any);

        const opsDigest: Record<string, unknown> = {};
        if (publishReady.length > 0) {
          const r = await sendDiscord('KKOTTI_RECOMMEND', '', [buildPublishReadyAlert(publishReady)]);
          opsDigest.publishReady = { sent: r.ok, count: publishReady.length };
        }
        if (revival.length > 0) {
          const r = await sendDiscord('KKOTTI_SCORE', '', [buildRevivalAlert(revival)]);
          opsDigest.revival = { sent: r.ok, count: revival.length };
        }
        if (zombie.length > 0) {
          const r = await sendDiscord('KKOTTI_SCORE', '', [buildZombieAlert(zombie)]);
          opsDigest.zombie = { sent: r.ok, count: zombie.length };
        }
        // #256 P4-4 — 좀비 감지 실시간 알림(근거+마진+수정 바로가기), 상위 5건.
        if (zombieDetected.length > 0) {
          const top = zombieDetected.slice(0, 5);
          const r = await sendDiscord('KKOTTI_SCORE', '', top.map(buildZombieDetectedAlert));
          opsDigest.zombieDetected = { sent: r.ok, count: zombieDetected.length, notified: top.length };
        }
        if (marginWarn.length > 0) {
          const r = await sendDiscord('PRICE_CHANGE', '', [buildMarginWarnAlert(marginWarn)]);
          opsDigest.marginWarn = { sent: r.ok, count: marginWarn.length };
        }
        results.opsDigest = opsDigest;
      });
    } catch (e) {
      results.opsDigest = { error: e instanceof Error ? e.message.slice(0, 100) : String(e) };
    }

    // PRICE-REVIEW (2026-12-13): '가격 다시 보기' counts only — app DB reads,
    // no Discord send, no external call, no price change (#409).
    try {
      const { counts } = await step.run('priceReview', 4_000, () => loadPriceReview());
      results.priceReview = counts;
    } catch (e) {
      results.priceReview = { error: e instanceof Error ? e.message.slice(0, 100) : String(e) };
    }

    // ── 3. Daily recommendation 데이터 산출 (KKOTTI_RECOMMEND 채널 발송 제거) ──
    // 2026-08-05 운영자 방향 확정: "오늘의 추천" 아침 알림은 자사 DB 상품이
    // 아니라 꼬띠의 **소싱 발굴 추천**(트렌드·니치 키워드 → 도소매 사이트에서
    // 발굴)이어야 한다. 자사 상품 정보는 추천이 아니라 좀비/부활/점수 알림
    // (섹션 2.5 publishReady/revival/zombie)에서 이미 다룬다.
    //
    // 따라서 이 buildRecommendEmbed(자사 DB 상품 추천) 발송을 KKOTTI_RECOMMEND
    // 채널에서 제거한다 — 이 발송이 매일 같은 자사 상품을 반복 추천하며
    // 소싱봇(별도 크론 sourcing-daily로 분리됨) 발송을 사실상 덮어쓰던
    // 원인이었다(같은 채널 이중 발송). computeRecommendation 산출값은
    // DB 영속화(섹션 4)에만 계속 쓴다.
    const season = getSeasonContext();
    let top5: Awaited<ReturnType<typeof computeRecommendation>>['top5'] = [];
    try {
      const rec = await step.run('recommendation', 6_000, () => computeRecommendation(products as any, season));
      top5 = rec.top5;
      results.trends = { source: rec.trendSource, keywords: rec.trendKeywords };
      results.recommendation = {
        sent: false,
        top5Count: top5.length,
        trendSource: rec.trendSource,
        note: 'KKOTTI_RECOMMEND now owned by sourcing bot (separate cron: sourcing-daily)',
      };
    } catch (e) {
      results.recommendationError = e instanceof Error ? e.message.slice(0, 100) : String(e);
    }

    // ── 4. Persist today's recommendation to DB ───────────────────────────
    try {
      if (top5.length > 0) {
        const todayDate = new Date();
        todayDate.setHours(0, 0, 0, 0);

        // #62/CURRENT.md §3-2: season_tag 필터가 없으면 같은 날짜의 sourcing
        // 레코드(sourcing-recommend가 별도로 관리)까지 지운다. 여기서는 daily
        // 추천 레코드(season_tag != 'sourcing')만 지운다.
        // One transaction: a timeout must not leave the day deleted but not rewritten.
        await step.run('saveRecommendation', 4_000, () => prisma.$transaction([
          prisma.daily_recommendations.deleteMany({
            where: { date: todayDate, season_tag: { not: 'sourcing' } },
          }),
          prisma.daily_recommendations.createMany({
            data: top5.map((item) => ({
              date:         todayDate,
              product_name: item.name,
              honey_score:  item.score,
              season_tag:   season?.label ?? null,
              status:       'sent',
            })),
          }),
        ]));

        results.dbSaved = top5.length;
      }
    } catch (e) {
      results.dbSavedError = e instanceof Error ? e.message.slice(0, 100) : String(e);
    }

    // ── A3-CRON-SYNC: Naver orders sync (added 2026-05-06) ────────────────
    // Daily auto-sync of last 24h orders. Without this, downstream modules
    // (auto confirm below, confirmation reminder widget, month review widget,
    // dashboard stats) all run on stale data. The sync route routes through
    // Tailscale Funnel via NAVER_PROXY_URL when set (production) or direct
    // Naver API call when not set (dev with registered home IP).
    try {
      // ORDER-SYNC-HOP (2026-12-14): in-process call, not an HTTP self-request.
      const { body: syncData } = await step.run('naverSync', ORDER_SYNC_BUDGET_MS, () => syncNaverOrders({ hours: 24 }));
      results.naverSync = {
        ok:      syncData.success ?? false,
        synced:  syncData.synced  ?? 0,
        skipped: syncData.skipped ?? 0,
        total:   syncData.total   ?? 0,
        period:  syncData.period  ?? null,
      };
    } catch (syncErr) {
      results.naverSyncError = syncErr instanceof Error ? syncErr.message.slice(0, 80) : String(syncErr);
    }

    // ── C-10: Order-confirmation reminder (D-AUTO-1, 2026-12-10) ─────────
    // Auto confirm (Naver POST) was switched off: the operator confirms in
    // /orders with one click, after seeing each order's supplier stock (#409 —
    // the app never changes store state by itself). This step only counts
    // PAID orders older than 2 hours and mentions them on the existing
    // OPS_REPORT channel. No Naver write, no local status change.
    try {
      await step.run('confirmReminder', 6_000, async () => {
        const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
        const pendingOrders = await prisma.order.findMany({
          where: {
            status: { in: ['PAID', 'PAYED'] },
            paidAt: { lt: twoHoursAgo },
          },
          select: { id: true, orderNumber: true, productName: true },
          orderBy: { paidAt: 'asc' },
        });
        results.confirmPending = pendingOrders.length;

        if (pendingOrders.length > 0) {
          const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? '';
          const r = await sendDiscord('OPS_REPORT', '', [{
            title: `발주확인 대기 ${pendingOrders.length}건`,
            description: [
              '결제 후 2시간이 지난 주문입니다. 자동 발주확인은 꺼져 있습니다.',
              '주문 화면에서 공급사 재고를 확인한 뒤 [발주확인]을 눌러 주세요.',
              appUrl ? `${appUrl}/orders?status=PAID` : '',
            ].filter(Boolean).join('\n'),
            color: 0xf59e0b,
            fields: pendingOrders.slice(0, 5).map(o => ({
              name: o.orderNumber?.slice(-12) ?? '',
              value: o.productName ?? '',
              inline: true,
            })),
            footer: { text: '꽃틔움 가든 · 발주확인 알림' },
            timestamp: new Date().toISOString(),
          }]).catch(() => null);
          results.confirmReminderSent = r?.ok ?? false;
        }
      });
    } catch (e) {
      results.confirmPendingError = String(e);
    }

    // ── D-3: Competition monitoring (daily scan) ─────────────────────────
    try {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
      // SEC-LOGIN: the app-wide lock lets this self-call through on the cron Bearer.
      const compData = await step.run('competition', 8_000, async (ms) => {
        const compRes = await fetch(`${baseUrl}/api/competition`, {
          method: 'POST',
          headers: process.env.CRON_SECRET ? { Authorization: `Bearer ${process.env.CRON_SECRET}` } : {},
          signal: AbortSignal.timeout(ms),
        });
        return compRes.json();
      });
      results.competitionAlerts = compData.alertCount ?? 0;
      results.competitionChecked = compData.totalChecked ?? 0;
    } catch (compErr) {
      results.competitionError = String(compErr);
    }

    // E-7(꼬띠 소싱 추천)은 2026-08-08 별도 크론(`/api/cron/sourcing-daily`,
    // 동일 시각 0 23 * * *)으로 분리됐다(#333 후속) — 여기서 순차 실행하면
    // 앞 단계 누적 지연으로 Hobby maxDuration을 초과해 아예 발송되지 않던
    // 문제의 근본원인이었다. 로직은 src/app/api/cron/sourcing-daily/route.ts
    // 참조. 이 파일에서는 완전히 제거(중복 발송 방지).

    // ── S: shipping drift check (PAR-1, #409) ───────────────────────────
    // Counts recipe <-> DB <-> store disagreements for the control tower badge.
    // Read only toward the store; no automatic fix. Bounded time budget.
    try {
      const d = await step.run('shippingDrift', SHIPPING_DRIFT_BUDGET_MS + 2_000,
        (ms) => runShippingDriftCheck(Math.min(ms, SHIPPING_DRIFT_BUDGET_MS)));
      results.shippingDrift = { recipeDb: d.recipeDb, storeMismatch: d.store.mismatch, storeChecked: d.store.checked, storeFailed: d.store.failed };
    } catch (e) {
      results.shippingDriftError = String(e).slice(0, 200);
    }

    // Sprint 7 P0-B enhancement: refresh DataLab category trend cache.
    // Powers the golden-window-tracker market context. Failure is non-fatal.
    try {
      const trendRefresh = await step.run('categoryTrend', 8_000, () => refreshCategoryTrendCache());
      results.categoryTrendRefresh = trendRefresh;
    } catch (trendErr) {
      results.categoryTrendRefreshError = String(trendErr).slice(0, 200);
    }

    const res = NextResponse.json({
      ok:        true,
      timestamp: new Date().toISOString(),
      ...results,
      timedOut:    step.timedOut,
      stepTimings: step.timings,
    });
    // cron_invocation_log shows which steps did not finish and what the store
    // import did (error_message, also on an 'ok' run).
    const note = naverImportNote(results.naverImport as Parameters<typeof naverImportNote>[0]);
    if (step.timedOut.length > 0) {
      res.headers.set('x-cron-outcome', 'partial_timeout');
      res.headers.set('x-cron-error', encodeURIComponent(`timed out: ${step.timedOut.join(', ')}; ${note}`));
    } else {
      res.headers.set('x-cron-error', encodeURIComponent(note));
    }
    return res;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[cron/daily] error:', msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
});
