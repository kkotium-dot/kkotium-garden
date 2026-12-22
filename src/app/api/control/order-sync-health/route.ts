// GET /api/control/order-sync-health — PAR-3 (#424): order-sync cron verdict
// from cron_invocation_log and recent orders. Read only.
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { orderSyncHealth } from '@/lib/cron/order-sync-health';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const since = new Date(Date.now() - 72 * 3600 * 1000);
    const [runs, recentOrders] = await Promise.all([
      prisma.cronInvocationLog.findMany({
        // CATCHUP: the Mac's catch-up order syncs count too.
        where: { OR: [{ path: '/api/cron/order-sync' }, { path: '/api/cron/catchup', outcome: { startsWith: 'orders=' } }] },
        orderBy: { receivedAt: 'desc' },
        take: 21,
        select: { receivedAt: true, outcome: true, durationMs: true, errorMessage: true },
      }),
      prisma.order.count({ where: { createdAt: { gte: since } } }),
    ]);
    const verdictRuns = runs.map((r) => ({ ...r, outcome: r.outcome?.replace(/^orders=/, '') ?? null }));
    return NextResponse.json({ success: true, ...orderSyncHealth(verdictRuns, recentOrders) });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
