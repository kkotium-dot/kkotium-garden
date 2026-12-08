import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';


export const dynamic = 'force-dynamic';

// SHIPPING_TEMPLATE_PATCH_FIX_2026-12-09 — String(null) used to persist the
// literal text "null" as naverTemplateNo (found in production: DMM_JCB_무료),
// which then leaked into the Excel 배송비 템플릿코드 cell. null / '' / 'null'
// all mean "cleared".
function optStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined' ? s : null;
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const body = await req.json();
    const data: any = {};
    if (body.name !== undefined) data.name = String(body.name).trim();
    if (body.platformCode !== undefined) data.platformCode = optStr(body.platformCode)?.toUpperCase() ?? null;
    if (body.supplierCode !== undefined) data.supplierCode = optStr(body.supplierCode)?.toUpperCase() ?? null;
    // Previously ignored keys — edits in the seed-planting template modal and
    // the 배송 레시피 page were silently dropped for these three fields.
    if (body.supplierId !== undefined) data.supplierId = optStr(body.supplierId);
    if (body.memo !== undefined) data.memo = optStr(body.memo);
    if (body.isPrimary !== undefined) data.isPrimary = Boolean(body.isPrimary);
    if (body.courierCode !== undefined) data.courierCode = String(body.courierCode).trim();
    if (body.shippingType !== undefined) data.shippingType = Number(body.shippingType);
    if (body.shippingFee !== undefined) data.shippingFee = Number(body.shippingFee);
    if (body.freeThreshold !== undefined) data.freeThreshold = body.freeThreshold ? Number(body.freeThreshold) : null;
    if (body.returnFee !== undefined) data.returnFee = Number(body.returnFee);
    if (body.exchangeFee !== undefined) data.exchangeFee = Number(body.exchangeFee);
    if (body.jejuFee !== undefined) data.jejuFee = Number(body.jejuFee);
    if (body.islandFee !== undefined) data.islandFee = Number(body.islandFee);
    if (body.naverTemplateNo !== undefined) data.naverTemplateNo = optStr(body.naverTemplateNo);
    if (body.bundleKey !== undefined) data.bundleKey = optStr(body.bundleKey);
    if (body.active !== undefined) data.active = Boolean(body.active);

    const template = await prisma.shippingTemplate.update({ where: { id: params.id }, data });
    return NextResponse.json({ success: true, template });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e?.message }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const productCount = await prisma.product.count({
      where: { shipping_template_id: params.id },
    });
    if (productCount > 0) {
      await prisma.shippingTemplate.update({ where: { id: params.id }, data: { active: false } });
      return NextResponse.json({ success: true, deactivated: true, productCount, message: `Linked to ${productCount} product(s) — deactivated instead of deleted.` });
    }
    await prisma.shippingTemplate.delete({ where: { id: params.id } });
    return NextResponse.json({ success: true, deleted: true });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e?.message }, { status: 500 });
  }
}
