// src/app/api/products/link-naver/route.ts
// ============================================================================
// DRAFT_LINK_2026-12-09 (#92) — connect an unpublished app product (seed
// planting draft) to the listing that is already on Naver.
//
// Why: a draft uploaded to Naver by Excel (or registered by hand in Store
// Center) stays "unpublished" in the app, while "import Naver products" brings
// the same listing in again as a NAVER-<no> shell row. Import links them
// automatically when the Naver seller code equals the app SKU; this endpoint
// covers the rest (blank or edited seller code).
//
// What it does (app DB only — never writes to Naver):
//   - keeps the draft's own content (name, images, options, SEO, detail)
//   - moves the Naver facts from the shell to the draft: naverProductId,
//     naver_status_type, status, benefit; supplier fields only where the draft
//     has none
//   - moves the shell's inventory history and stock alerts to the draft so
//     source-gone counting continues
//   - deletes the shell row
// POST { draftId, naverProductId, prefer?, dryRun? } — dryRun (default) returns the plan only.
//
// prefer = 'naver' (D-LINK-2, operator decision 2026-12-09: "the listing that is
// already up on the store is the truth"): keep the imported row, whose name,
// images, price, category and detail came from Naver, and take only SOURCING
// facts from the draft (supplier, supplier product code, cost, shipping
// template) where the imported row lacks them; then delete the draft.
// prefer = 'app' (default): the original behaviour described above.
// ============================================================================

import { appStatusFromNaver } from '@/lib/products/published-status';
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseSellerManagementCode, UNASSIGNED_SUPPLIER } from '@/lib/products/seller-code-parse';

export const dynamic = 'force-dynamic';

const SHELL_SKU_PREFIX = 'NAVER-';
const ORIGIN_KIND_HYBRID = 'HYBRID';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const draftId = typeof body?.draftId === 'string' ? body.draftId.trim() : '';
    const naverProductId = typeof body?.naverProductId === 'string' ? body.naverProductId.trim() : '';
    const dryRun = body?.dryRun !== false;
    if (!draftId || !naverProductId) {
      return NextResponse.json({ success: false, error: 'draftId and naverProductId are required' }, { status: 400 });
    }

    const draft = await prisma.product.findUnique({ where: { id: draftId } });
    if (!draft) return NextResponse.json({ success: false, error: 'draft not found' }, { status: 404 });
    if (draft.naverProductId) {
      return NextResponse.json({ success: false, error: 'draft is already linked', naverProductId: draft.naverProductId }, { status: 409 });
    }

    const shell = await prisma.product.findUnique({ where: { naverProductId } });
    if (!shell) {
      return NextResponse.json({
        success: false,
        error: 'no imported listing with this Naver product no. - run "import Naver products" first',
      }, { status: 404 });
    }
    if (!shell.sku.startsWith(SHELL_SKU_PREFIX)) {
      // The Naver listing belongs to another app-authored product; merging two
      // authored products would silently drop one side's content.
      return NextResponse.json({
        success: false,
        error: 'this Naver listing is already linked to an app-authored product',
        linkedProductId: shell.id,
        linkedSku: shell.sku,
      }, { status: 409 });
    }
    const shellOrderItems = await prisma.orderItem.count({ where: { productId: shell.id } });
    if (shellOrderItems > 0) {
      return NextResponse.json({ success: false, error: 'imported listing has order items; refusing to delete it' }, { status: 409 });
    }

    if (body?.prefer === 'naver') {
      const placeholder = await prisma.supplier.findUnique({ where: { code: UNASSIGNED_SUPPLIER.code }, select: { id: true } });
      const draftHasRealSupplier = !!draft.supplierId && draft.supplierId !== placeholder?.id;
      const parsedDraftCode = parseSellerManagementCode(draft.sku);
      const draftCode = draft.supplier_product_code ?? parsedDraftCode.supplierProductCode;
      const draftPlatform = draft.supplier_platform_code ?? (draftCode ? parsedDraftCode.platform : null);
      const shellStatus = appStatusFromNaver(shell.naver_status_type);
      const shellUpdate: Prisma.ProductUpdateInput = {
        origin_kind: ORIGIN_KIND_HYBRID,
        // X (2026-12-12): keep the kept listing's app status in step with the store.
        ...(shellStatus && shellStatus !== shell.status ? { status: shellStatus } : {}),
        // The draft records where the operator actually sourced the item, so it
        // wins over the import-time guess for supplier fields.
        ...(draftHasRealSupplier ? { supplier: { connect: { id: draft.supplierId } } } : {}),
        ...(draftCode ? { supplier_product_code: draftCode, supplier_platform_code: draftPlatform } : {}),
        ...((!shell.supplierPrice || shell.supplierPrice === 0) && draft.supplierPrice ? { supplierPrice: draft.supplierPrice } : {}),
        ...(!shell.shipping_template_id && draft.shipping_template_id ? { shipping_template_id: draft.shipping_template_id } : {}),
      };
      const draftOrderItems = await prisma.orderItem.count({ where: { productId: draft.id } });
      if (draftOrderItems > 0) {
        return NextResponse.json({ success: false, error: 'draft has order items; refusing to delete it' }, { status: 409 });
      }
      const planNaver = {
        prefer: 'naver',
        keep: { id: shell.id, sku: shell.sku, name: shell.name, naverStatus: shell.naver_status_type },
        takeFromDraft: Object.keys(shellUpdate).filter((k) => k !== 'origin_kind'),
        deletes: [{ id: draft.id, sku: draft.sku, name: draft.name }],
      };
      if (dryRun) return NextResponse.json({ success: true, dryRun: true, plan: planNaver });
      await prisma.$transaction(async (tx) => {
        await tx.inventorySnapshot.updateMany({ where: { productId: draft.id }, data: { productId: shell.id } });
        await tx.lowStockAlert.updateMany({ where: { productId: draft.id }, data: { productId: shell.id } });
        await tx.product.update({ where: { id: shell.id }, data: shellUpdate });
        await tx.product.delete({ where: { id: draft.id } });
      });
      return NextResponse.json({ success: true, dryRun: false, plan: planNaver });
    }

    const draftUpdate: Prisma.ProductUpdateInput = {
      naverProductId: shell.naverProductId,
      naver_status_type: shell.naver_status_type,
      // X (2026-12-12): app status follows the store status (published-status.ts).
      status: appStatusFromNaver(shell.naver_status_type) ?? shell.status,
      origin_kind: ORIGIN_KIND_HYBRID,
      ...(draft.customer_benefit == null && shell.customer_benefit != null
        ? { customer_benefit: shell.customer_benefit as Prisma.InputJsonValue }
        : {}),
      ...(draft.instant_discount == null && shell.instant_discount != null ? { instant_discount: shell.instant_discount } : {}),
      ...(!draft.supplier_product_code && shell.supplier_product_code
        ? { supplier_product_code: shell.supplier_product_code, supplier_platform_code: shell.supplier_platform_code }
        : {}),
      ...(!draft.salesCount && shell.salesCount ? { salesCount: shell.salesCount } : {}),
      ...(!draft.lastSaleDate && shell.lastSaleDate ? { lastSaleDate: shell.lastSaleDate } : {}),
    };

    const plan = {
      draft: { id: draft.id, sku: draft.sku, name: draft.name },
      shell: { id: shell.id, sku: shell.sku, name: shell.name, naverStatus: shell.naver_status_type },
      moves: Object.keys(draftUpdate),
      inventorySnapshots: await prisma.inventorySnapshot.count({ where: { productId: shell.id } }),
      deletes: [shell.id],
    };
    if (dryRun) return NextResponse.json({ success: true, dryRun: true, plan });

    await prisma.$transaction(async (tx) => {
      await tx.inventorySnapshot.updateMany({ where: { productId: shell.id }, data: { productId: draft.id } });
      await tx.lowStockAlert.updateMany({ where: { productId: shell.id }, data: { productId: draft.id } });
      // naverProductId is unique: free it on the shell before giving it to the draft.
      await tx.product.update({ where: { id: shell.id }, data: { naverProductId: null } });
      await tx.product.update({ where: { id: draft.id }, data: draftUpdate });
      await tx.product.delete({ where: { id: shell.id } });
    });

    return NextResponse.json({ success: true, dryRun: false, plan });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[products/link-naver]', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
