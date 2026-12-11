// src/app/api/products/[id]/substitute-sources/route.ts
// SUBSTITUTE_FINDER_2026-12-09 (D-SOURCE-1) — GET candidates: the same item
// sold by other sellers, confirmed on sale with live stock and price.
// L (2026-12-11): Domeggook and OwnerClan are searched at the same time
// (findSubstituteSourcesMulti); each candidate carries its platform. A slow or
// failing platform only drops its own candidates and is listed in `errors`.
// N2 (2026-12-12): `?platforms=DMM` / `?platforms=OWC` searches one platform so
// the panel shows Domeggook first and loads OwnerClan (slow, throttled) in a
// separate request. No parameter = both, as before.
// Read-only; nothing is changed in the app or on Naver.
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { findSubstituteSourcesMulti, SUBSTITUTE_PLATFORMS } from '@/lib/sources/substitute-finder';

export const dynamic = 'force-dynamic';
export const maxDuration = 40;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const known: readonly string[] = SUBSTITUTE_PLATFORMS;
    const requested = (req.nextUrl.searchParams.get('platforms') ?? '')
      .split(',').map((x) => x.trim().toUpperCase()).filter((x) => known.includes(x));
    const platforms = requested.length > 0 ? requested : SUBSTITUTE_PLATFORMS;
    const p = await prisma.product.findUnique({
      where: { id: params.id },
      select: { id: true, name: true, salePrice: true, supplier_product_code: true },
    });
    if (!p) return NextResponse.json({ success: false, error: 'product not found' }, { status: 404 });
    const { candidates, errors } = await findSubstituteSourcesMulti({
      name: p.name,
      salePrice: p.salePrice,
      currentProductNo: p.supplier_product_code,
    }, platforms);
    return NextResponse.json({ success: true, productId: p.id, platforms, candidates, errors });
  } catch (e: unknown) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
