// src/app/api/products/[id]/substitute-sources/route.ts
// SUBSTITUTE_FINDER_2026-12-09 (D-SOURCE-1) — GET candidates: the same item
// sold by other Domeggook sellers, confirmed on sale with live stock and price.
// Read-only; nothing is changed in the app or on Naver.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdapter } from '@/lib/sources';
import { findSubstituteSources } from '@/lib/sources/substitute-finder';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const p = await prisma.product.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, salePrice: true, supplier_product_code: true },
    });
    if (!p) return NextResponse.json({ success: false, error: 'product not found' }, { status: 404 });
    const adapter = getAdapter('DMM');
    if (!adapter) return NextResponse.json({ success: false, error: 'DMM adapter not registered' }, { status: 500 });
    const candidates = await findSubstituteSources(adapter, {
      name: p.name,
      salePrice: p.salePrice,
      currentProductNo: p.supplier_product_code,
    });
    return NextResponse.json({ success: true, productId: p.id, candidates });
  } catch (e: unknown) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
