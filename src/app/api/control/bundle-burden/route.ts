// GET /api/control/bundle-burden — SHIP-MARGIN-3: this KST month's bundle
// shipping extra burden (paid to suppliers - received) against the monthly
// budget (StoreSettings.bundle_burden_budget, default 20,000). Read only, no
// automatic fix.
import { NextResponse } from 'next/server';
import { loadMonthBurden } from '@/lib/shipping/bundle-burden.server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json({ success: true, ...(await loadMonthBurden()) });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
