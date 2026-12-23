// src/app/api/cron/order-sync/route.ts
// ============================================================================
// ORDER-SYNC cron (#193) — dedicated order sync so status transitions
// (구매확정/취소/반품) stay fresh. The Vercel plan caps cron FREQUENCY at daily
// (deploy fails on a sub-daily schedule — vercel.com/docs/cron-jobs/usage-and-pricing),
// so this runs once daily at 11:00 UTC (20:00 KST), staggered ~12h from cron/daily
// (23:00 UTC) → orders effectively sync ~2x/day within the plan limit.
//
// Runs syncNaverOrders (the 3-endpoint last-changed flow, #192) with a
// 48h lookback — wide enough to bridge the gap between the two daily runs so no
// transition is missed.
// ORDER-SYNC-MORNING (2026-12-14): a second schedule on the same path at 01:00
// UTC (10:00 KST). All Naver calls leave through the home proxy on the owner's
// Mac, which is often asleep at the 20:00 KST run (#23 investigation); the
// morning run sits clear of daily/sourcing-daily (23:00 UTC) and
// inventory-sync (00:00 UTC). Runs are told apart by x-vercel-cron-schedule. CRON_SECRET guarded (Vercel cron passes the Bearer header);
// ORDER-SYNC-HOP (2026-12-14): the sync used to be reached over HTTP through
// NEXT_PUBLIC_APP_URL/api/naver/orders. Every run answered in about 40 ms
// with no log from the inner route and an old response shape (no 'detail'),
// i.e. the cron never reached the live sync. It now calls the shared function
// in-process: no self-request, no URL to point at the wrong deployment, no
// fetch cache in between.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { withCronLogging } from '@/lib/cron/with-logging';
import { syncNaverOrdersWithin, OrderSyncTimeoutError } from '@/lib/naver/order-sync';
import { alertSyncFailure, SYNC_ALERT_MARK, type SyncRun } from '@/lib/naver/order-alerts';
import { sendDiscord } from '@/lib/discord';
import { prisma } from '@/lib/prisma';

// DAILY-SYNC-BUDGET: stop waiting at 50s so the outcome is written before
// maxDuration (60s) ends the function.
const ORDER_SYNC_BUDGET_MS = 50_000;

export const dynamic = 'force-dynamic';
// The sync now runs inside this function (same limit as /api/naver/orders).
export const maxDuration = 60;

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // dev: no secret = open
  return req.headers.get('authorization') === `Bearer ${secret}`;
}

// ALERT (2026-12-24): earlier finished order reads (this cron and the Mac
// catchup), read from cron_invocation_log. The current row has no outcome yet.
const READ_RUNS = [
  { path: '/api/cron/order-sync', outcome: { not: null } },
  { path: '/api/cron/catchup', outcome: { startsWith: 'orders=' } },
];

async function loadSyncRuns(): Promise<{ previous: SyncRun[]; lastSuccessAt: Date | null }> {
  const [previous, lastSuccess] = await Promise.all([
    prisma.cronInvocationLog.findMany({
      where: { OR: READ_RUNS },
      orderBy: { receivedAt: 'desc' },
      take: 20,
      select: { receivedAt: true, outcome: true, errorMessage: true },
    }),
    prisma.cronInvocationLog.findFirst({
      where: {
        OR: [
          { path: '/api/cron/order-sync', outcome: { startsWith: 'ok' } },
          { path: '/api/cron/catchup', outcome: 'orders=ok' },
        ],
      },
      orderBy: { receivedAt: 'desc' },
      select: { receivedAt: true },
    }),
  ]);
  return { previous, lastSuccessAt: lastSuccess?.receivedAt ?? null };
}

export const GET = withCronLogging('/api/cron/order-sync', async (req: NextRequest) => {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  // PAR-3 (ORDER-SYNC-SILENT, #424): never swallow a zero result or an upstream
  // error. The reason goes to cron_invocation_log.outcome via x-cron-outcome
  // (with-logging.ts); upstream failures return 502 instead of a 200 'ok'.
  const done = async (body: Record<string, unknown>, status: number, outcome: string, error?: string) => {
    const headers: Record<string, string> = { 'x-cron-outcome': outcome };
    const alerted = await alertSyncFailure(outcome, loadSyncRuns, (embed) => sendDiscord('STOCK_ALERT', '', [embed]));
    if (error) headers['x-cron-error'] = encodeURIComponent(error.slice(0, 400) + (alerted ? SYNC_ALERT_MARK : ''));
    return NextResponse.json(body, { status, headers });
  };
  try {
    const { status, body: data } = await syncNaverOrdersWithin({ hours: 48 }, ORDER_SYNC_BUDGET_MS);
    const res = { ok: status >= 200 && status < 300, status };
    const body = {
      ok:      data.success ?? false,
      synced:  data.synced  ?? 0,
      skipped: data.skipped ?? 0,
      total:   data.total   ?? 0,
      changed: data.changed ?? 0,
      period:  data.period  ?? null,
      timestamp: new Date().toISOString(),
    };
    if (!res.ok || data.success !== true) {
      // ORDER-SYNC-ROOT: the inner route's real cause (detail) first, then its message.
      const why = [data.naverStatus, data.detail, data.error].filter(Boolean).map(String).join(' | ') || `HTTP ${res.status}`;
      console.error('[cron/order-sync] upstream failed:', res.status, why);
      return done({ ...body, ok: false, error: why }, 502, `error_upstream_${data.naverStatus ? String(data.naverStatus) : res.status}`, why);
    }
    if (!Number(data.total)) return done(body, 200, 'ok_zero');
    return done(body, 200, 'ok');
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[cron/order-sync] error:', msg);
    if (e instanceof OrderSyncTimeoutError) return done({ ok: false, error: msg }, 504, 'error_timeout', msg);
    return done({ ok: false, error: msg }, 500, 'error_fetch', msg);
  }
});
