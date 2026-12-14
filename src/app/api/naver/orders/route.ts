// GET /api/naver/orders — sync Naver orders into DB.
// The sync lives in src/lib/naver/order-sync.ts (ORDER-SYNC-HOP 2026-12-14) so
// the crons call it directly instead of over HTTP; this route keeps the manual
// sync button (manual=1) and the Bearer CRON_SECRET path working as before.

import { NextRequest, NextResponse } from 'next/server';
import { syncNaverOrders } from '@/lib/naver/order-sync';

export const dynamic = 'force-dynamic';
// Longer backfill windows (e.g. hours=720 -> 32 Naver calls) need more than the default.
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const url    = new URL(request.url);
  const hours  = Number(url.searchParams.get('hours') ?? '24');
  const manual = url.searchParams.get('manual') === '1';
  // ORDER-SYNC-2: backfill re-fetches every locally stored order.
  const backfill = url.searchParams.get('backfill') === '1';
  // ORDER_BACKFILL_RANGE_2026-12-09: endHours slices a long gap.
  const endHours = Number(url.searchParams.get('endHours') ?? '0');

  const authHeader = request.headers.get('authorization');
  if (!manual && process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { status, body } = await syncNaverOrders({ hours, endHours, backfill });
  return NextResponse.json(body, { status });
}
