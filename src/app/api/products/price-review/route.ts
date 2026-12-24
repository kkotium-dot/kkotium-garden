// src/app/api/products/price-review/route.ts
// PRICE-REVIEW (2026-12-13) — GET only. '가격 다시 보기' list + counts
// (?summary=1 → counts only, for the dashboard to-do row). App DB reads only;
// never changes a store price (#409), no external call.
import { NextRequest, NextResponse } from 'next/server';
import { loadPriceReview } from '@/lib/products/price-review.server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { settings, items, counts, unknownCost } = await loadPriceReview();
    if (req.nextUrl.searchParams.get('summary') === '1') {
      return NextResponse.json({ success: true, settings, counts });
    }
    return NextResponse.json({ success: true, settings, counts, items, unknownCost });
  } catch (e) {
    console.error('[GET /api/products/price-review]', e);
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
