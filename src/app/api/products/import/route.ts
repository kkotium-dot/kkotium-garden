// src/app/api/products/import/route.ts
// ============================================================================
// PRODUCT-LINK PL-1 — import selected Naver products into the local app.
//
// body: { items: [{ originProductNo?, channelProductNo? }] }
//   - originProductNo given (picker path) → getProduct → map → create.
//   - only channelProductNo given (manual entry) → getChannelProduct to
//     normalize to originProductNo first.
// The logic lives in src/lib/products/import-naver.ts (shared with the daily
// cron step, E 2026-12-10). Naver write 0.
// ============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { importNaverProducts, ImportSetupError, type ImportItem } from '@/lib/products/import-naver';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: { items?: ImportItem[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: '잘못된 요청 본문' }, { status: 400 });
  }
  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0) {
    return NextResponse.json({ success: false, error: '연동할 상품이 없습니다.' }, { status: 400 });
  }
  try {
    const { imported, linked, skipped, failed } = await importNaverProducts(items);
    return NextResponse.json({ success: true, imported, linked, skipped, failed });
  } catch (e) {
    if (e instanceof ImportSetupError) {
      return NextResponse.json({ success: false, error: e.message }, { status: 400 });
    }
    throw e;
  }
}
