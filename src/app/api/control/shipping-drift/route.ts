// GET /api/control/shipping-drift — PAR-1: latest daily shipping drift summary
// (StoreSettings.shipping_drift) plus a live recipe <-> DB count. Read only.
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { recipeMismatch, type ShippingDriftSummary } from '@/lib/shipping/shipping-drift';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [settings, products] = await Promise.all([
      prisma.storeSettings.findUnique({ where: { id: 'default' }, select: { shippingDrift: true } }),
      prisma.product.findMany({
        where: { naverProductId: { not: null }, shipping_template_id: { not: null } },
        select: { shipping_fee_type: true, shipping_templates: { select: { shippingType: true, shippingFee: true, freeThreshold: true } } },
      }),
    ]);
    const daily = (settings?.shippingDrift ?? {}) as Partial<ShippingDriftSummary>;
    const recipeDb = products.filter((p) => recipeMismatch(p.shipping_fee_type, p.shipping_templates)).length;
    return NextResponse.json({
      success: true,
      recipeDb,
      storeMismatch: daily.store?.mismatch ?? null,
      storeCheckedAt: daily.checkedAt ?? null,
      total: recipeDb + (daily.store?.mismatch ?? 0),
    });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
