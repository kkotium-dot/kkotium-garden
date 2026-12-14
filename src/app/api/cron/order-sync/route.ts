// src/app/api/cron/order-sync/route.ts
// ============================================================================
// ORDER-SYNC cron (#193) — dedicated order sync so status transitions
// (구매확정/취소/반품) stay fresh. The Vercel plan caps cron FREQUENCY at daily
// (deploy fails on a sub-daily schedule — vercel.com/docs/cron-jobs/usage-and-pricing),
// so this runs once daily at 11:00 UTC (20:00 KST), staggered ~12h from cron/daily
// (23:00 UTC) → orders effectively sync ~2x/day within the plan limit.
//
// Delegates to /api/naver/orders (the 3-endpoint last-changed flow, #192) with a
// 48h lookback — wide enough to bridge the gap between the two daily runs so no
// transition is missed.
// ORDER-SYNC-MORNING (2026-12-14): a second schedule on the same path at 01:00
// UTC (10:00 KST). All Naver calls leave through the home proxy on the owner's
// Mac, which is often asleep at the 20:00 KST run (#23 investigation); the
// morning run sits clear of daily/sourcing-daily (23:00 UTC) and
// inventory-sync (00:00 UTC). Runs are told apart by x-vercel-cron-schedule. CRON_SECRET guarded (Vercel cron passes the Bearer header);
// the sync route enforces the same secret when `manual` is absent.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { withCronLogging } from '@/lib/cron/with-logging';

export const dynamic = 'force-dynamic';

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // dev: no secret = open
  return req.headers.get('authorization') === `Bearer ${secret}`;
}

export const GET = withCronLogging('/api/cron/order-sync', async (req: NextRequest) => {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  // PAR-3 (ORDER-SYNC-SILENT, #424): never swallow a zero result or an upstream
  // error. The reason goes to cron_invocation_log.outcome via x-cron-outcome
  // (with-logging.ts); upstream failures return 502 instead of a 200 'ok'.
  const done = (body: Record<string, unknown>, status: number, outcome: string, error?: string) => {
    const headers: Record<string, string> = { 'x-cron-outcome': outcome };
    if (error) headers['x-cron-error'] = encodeURIComponent(error.slice(0, 400));
    return NextResponse.json(body, { status, headers });
  };
  try {
    const baseUrl    = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
    const cronSecret = process.env.CRON_SECRET ?? '';
    const res = await fetch(`${baseUrl}/api/naver/orders?hours=48`, {
      headers: cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {},
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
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
    return done({ ok: false, error: msg }, 500, 'error_fetch', msg);
  }
});
