// src/app/api/naver/register/route.ts
// DEPRECATED (410 Gone) — NAVER_DIRECT_FIX_2026-12-09.
// The B-12 rewrite of this route still built a partial payload (no options,
// no product notice, fixed stock 999, no Naver image upload) and had no
// caller left in the app. POST /api/naver/products/register is the single
// registration path (full builder, shipping template, dryRun pre-flight).
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: 'Deprecated. Use POST /api/naver/products/register.',
      replacement: { method: 'POST', path: '/api/naver/products/register' },
    },
    { status: 410 },
  );
}
