// GET /api/naver/market-analysis — ended.
// Naver shut down the shopping search Open API (v1/search/shop.json) on
// 2026-07-31 with no replacement, so this route calls nothing and says so.
// The app no longer requests it; kept so an old open tab gets a clear answer.

import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({ success: false, code: 'SHOPPING_SEARCH_ENDED' });
}
