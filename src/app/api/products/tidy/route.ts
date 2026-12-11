// GET /api/products/tidy — O (2026-12-12): 미발행 정리 판정 (read-only).
// Returns, for every unpublished / store-deleted product, the hybrid tidy
// verdict (tidy-suggest.ts) with its Korean reason text.
import { NextResponse } from 'next/server';
import { loadTidyVerdicts } from '@/lib/products/tidy-suggest-load';
import { tidyReasonText } from '@/lib/products/tidy-suggest';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const rows = await loadTidyVerdicts();
    return NextResponse.json({
      success: true,
      verdicts: rows.map((r) => ({ productId: r.productId, ...r.verdict, reason: tidyReasonText(r.verdict) })),
    });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
