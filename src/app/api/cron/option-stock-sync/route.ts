// src/app/api/cron/option-stock-sync/route.ts
// ============================================================================
// T (2026-12-12): daily per-option supplier stock read (18:30 UTC = 03:30 KST).
// Separate from inventory-sync (already ~41 s). Published products only, 50 s
// budget, unfinished products continue the next day. Display only (#409):
// no store write, no Discord. Logic: src/lib/option-stock-sync.ts.
//
// Manual trigger:
//   curl -H "Authorization: Bearer ${CRON_SECRET}" \
//     https://kkotium-garden.vercel.app/api/cron/option-stock-sync
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { syncOptionStock } from '@/lib/option-stock-sync';
import { withCronLogging } from '@/lib/cron/with-logging';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = withCronLogging('/api/cron/option-stock-sync', async (request: NextRequest) => {
  const expectedSecret = process.env.CRON_SECRET;
  if (expectedSecret && request.headers.get('authorization') !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await syncOptionStock();
    return NextResponse.json({ ok: true, ...result, runAt: new Date().toISOString() });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg, runAt: new Date().toISOString() }, { status: 500 });
  }
});
