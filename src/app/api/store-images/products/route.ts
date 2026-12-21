// src/app/api/store-images/products/route.ts
// Store image maker v1 — GET only, read only.
//   ?days=14            new products (default list)
//   ?ids=a,b            specific products (manual add)
//   ?q=text             name search (manual add)
import { NextRequest, NextResponse } from 'next/server';
import { loadNewProducts, loadProductsByIds, searchProductsByName } from '@/lib/store-image/store-image-data.server';
import { clampDays } from '@/lib/store-image/formats';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const ids = sp.get('ids');
    const q = sp.get('q');
    if (ids) {
      const list = ids.split(',').map((s) => s.trim()).filter(Boolean);
      return NextResponse.json({ success: true, items: await loadProductsByIds(list) });
    }
    if (q) {
      return NextResponse.json({ success: true, items: await searchProductsByName(q) });
    }
    const days = clampDays(sp.get('days'));
    return NextResponse.json({ success: true, days, items: await loadNewProducts({ days }) });
  } catch (e) {
    console.error('[GET /api/store-images/products]', e);
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
