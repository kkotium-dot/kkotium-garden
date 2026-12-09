// POST /api/naver/products        — register product on Naver
// PUT  /api/naver/products?id=X  — DEPRECATED, delegates to /api/naver/products/update
// GET  /api/naver/products/check — connectivity check

import { NextRequest, NextResponse } from 'next/server';
import { checkNaverConnection } from '@/lib/naver/api-client';

// GET /api/naver/products/check — test API connectivity
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  if (url.searchParams.get('check') === '1') {
    const result = await checkNaverConnection();
    return NextResponse.json(result);
  }
  return NextResponse.json({ error: 'Use ?check=1 for connectivity test' }, { status: 400 });
}

// POST /api/naver/products — DEPRECATED (410 Gone), NAVER_DIRECT_FIX_2026-12-09.
//
// This handler registered with toNaverPayload() — a legacy minimal payload
// (representativeImageUrl/optionalImageUrls are not v2 field names; no
// deliveryInfo, origin, product notice, options, benefit; no Naver image
// upload, while v2 rejects external image URLs). The seed page's "register to
// Naver directly" button was still calling it. Every caller now uses
// POST /api/naver/products/register (full builder + dryRun pre-flight).
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: 'Deprecated. Use POST /api/naver/products/register (full payload builder + dryRun).',
      replacement: { method: 'POST', path: '/api/naver/products/register', body: { productId: '<productId>', dryRun: true } },
    },
    { status: 410 },
  );
}

// PUT /api/naver/products?id={productId} — DEPRECATED (410 Gone).
//
// This handler used to rebuild the payload via toNaverPayload() (a legacy,
// INCOMPLETE builder — no origin / notice / options / delivery) and PUT it. Under
// rule 3-7 (Naver v2 PUT is a FULL REPLACE — omitted fields are removed) that
// partial rebuild would WIPE 원산지 · 상품정보제공고시 · 옵션 · 배송정보 on every
// update. It also had no dryRun/confirm irreversible-write gate.
//
// The route is dead in-app (no caller — the publish-preview screen calls the
// canonical POST /api/naver/products/update, which rebuilds the COMPLETE payload
// via buildNaverProductPayload, GETs current Naver state for null-defense, and
// gates the real PUT behind confirm:true). Rather than duplicate that logic or
// keep a destructive partial-PUT path, this handler now refuses and delegates.
export async function PUT(request: NextRequest) {
  const url = new URL(request.url);
  const productId = url.searchParams.get('id');
  return NextResponse.json(
    {
      success: false,
      error:
        '이 엔드포인트는 더 이상 사용되지 않습니다. 상품 수정은 POST /api/naver/products/update 를 사용하세요 (전체 페이로드 교체 + dryRun/confirm 게이트).',
      deprecated: true,
      use: {
        method: 'POST',
        endpoint: '/api/naver/products/update',
        body: { productId: productId ?? '<productId>', dryRun: true, confirm: false },
      },
    },
    { status: 410 },
  );
}

export const dynamic = 'force-dynamic';
