// GET /api/cron/catchup?proxy=0|1 — CATCHUP (2026-12-22). Not a Vercel cron:
// the Mac's launchd job (scripts/catchup.sh) calls it on login and every 15 min,
// so order sync missed while the Mac slept runs as soon as it is back. The
// server decides from cron_invocation_log (planCatchup). Store reads only; no
// Naver write (#409).
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withCronLogging } from '@/lib/cron/with-logging';
import { planCatchup } from '@/lib/cron/catchup-plan';
import { partialHeaders } from '@/lib/cron/poll-budget';
import { pollAppRegisteredInventory } from '@/lib/dome-inventory-poller';
import { syncNaverOrdersWithin } from '@/lib/naver/order-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 300; // OwnerClan reads take 31-90s+ (12-23)

const PATH = '/api/cron/catchup';
const ORDER_SYNC_BUDGET_MS = 50_000;

export const GET = withCronLogging(PATH, async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const done = (body: Record<string, unknown>, status: number, outcome: string, error?: string) => {
    const headers: Record<string, string> = { 'x-cron-outcome': outcome };
    if (error) headers['x-cron-error'] = encodeURIComponent(error.slice(0, 400));
    return NextResponse.json(body, { status, headers });
  };

  const runs = await prisma.cronInvocationLog.findMany({
    where: {
      path: { in: [PATH, '/api/cron/order-sync', '/api/cron/inventory-sync', '/api/cron/stock-alert-pm'] },
      receivedAt: { gte: new Date(Date.now() - 14 * 24 * 3_600_000) },
    },
    select: { path: true, outcome: true, receivedAt: true },
  });
  const plan = planCatchup(runs, req.nextUrl.searchParams.get('proxy') !== '0');
  if (plan.job === 'idle') return done({ ok: true, ...plan }, 200, plan.outcome);

  if (plan.job === 'inventory') {
    try {
      const result = await pollAppRegisteredInventory();
      const partial = partialHeaders(result);
      return done({ ok: true, ...plan, result }, 200, partial['x-cron-outcome'] ? 'inv=partial' : 'inv=ok',
        partial['x-cron-error'] ? decodeURIComponent(partial['x-cron-error']) : undefined);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return done({ ok: false, ...plan, error: why }, 500, 'inv=error', why);
    }
  }

  try {
    const { status, body } = await syncNaverOrdersWithin({ hours: plan.hours }, ORDER_SYNC_BUDGET_MS);
    if (status >= 300 || body.success !== true) {
      const why = [body.naverStatus, body.detail, body.error].filter(Boolean).map(String).join(' | ') || `HTTP ${status}`;
      return done({ ok: false, ...plan, error: why }, 502, 'orders=error', why);
    }
    return done({ ok: true, ...plan, synced: body.synced ?? 0, total: body.total ?? 0 }, 200, 'orders=ok');
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return done({ ok: false, ...plan, error: why }, 504, 'orders=error', why);
  }
});
