// src/app/api/products/batch-register/route.ts
// C-3: Batch registration API — register multiple products to Naver at once
// POST { productIds: string[], dryRun?: boolean }
// Sequential registration with 2-second delay between each (Naver rate limit)

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { buildNaverProductPayload } from '@/lib/naver/product-builder';
import { naverRequest, getProduct } from '@/lib/naver/api-client';
import { readBackCategory } from '@/lib/naver/category-readback';
import { sendDiscord } from '@/lib/discord';
import { assertPublishable } from '@/lib/products/publish-review-gate';
import { hasCost } from '@/lib/products/product-margin';
import costUnknown from '@/lib/products/cost-unknown.strings.ko.json';

export const dynamic = 'force-dynamic';

const RATE_LIMIT_DELAY = 2000; // 2 seconds between API calls (Naver limit)

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { productIds, dryRun } = body as {
      productIds: string[];
      dryRun?: boolean;
    };

    if (!Array.isArray(productIds) || productIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'productIds required (array)' },
        { status: 400 },
      );
    }

    if (productIds.length > 20) {
      return NextResponse.json(
        { success: false, error: 'Maximum 20 products per batch' },
        { status: 400 },
      );
    }

    // Load all products with supplier + shipping template
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        supplier: {
          include: {
            defaultShippingTemplate: true,
          },
        },
        shipping_templates: true,
      },
    });

    if (products.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No products found' },
        { status: 404 },
      );
    }

    // 2026-06-02 P0 (DEBT-06 fix): read addressBookNo from dedicated columns.
    // Previous raw-SQL `SELECT key, value FROM store_settings` assumed a
    // non-existent key/value table and silently returned 0 → broken payloads.
    const settings = await prisma.storeSettings.findFirst({
      select: { releaseAddressId: true, returnAddressId: true },
    });
    const shippingAddressId = settings?.releaseAddressId ? Number(settings.releaseAddressId) : 0;
    const returnAddressId   = settings?.returnAddressId  ? Number(settings.returnAddressId)  : 0;

    if (!dryRun && (!shippingAddressId || !returnAddressId)) {
      return NextResponse.json({
        success: false,
        error:
          '네이버 출고지/반품지 주소록이 캐시되지 않아 배치 발행할 수 없습니다. ' +
          'GET /api/naver/addressbooks 를 먼저 호출해주세요.',
        action: 'SYNC_ADDRESSBOOK',
        endpoint: 'GET /api/naver/addressbooks',
      }, { status: 400 });
    }

    // Process each product
    const results: Array<{
      id: string;
      name: string;
      sku: string;
      status: 'success' | 'skipped' | 'error';
      naverProductId?: string;
      error?: string;
      categoryWarning?: string;
    }> = [];

    for (let i = 0; i < products.length; i++) {
      const product = products[i];

      // Skip already registered
      if (product.naverProductId) {
        results.push({
          id: product.id,
          name: product.name,
          sku: product.sku,
          status: 'skipped',
          error: 'Already registered on Naver',
          naverProductId: product.naverProductId,
        });
        continue;
      }

      // BATCH-REG-COST: unknown cost is never registered; dryRun reports it too.
      // The review gate below does not catch it (margin leaves the score).
      if (!hasCost(product.supplierPrice)) {
        results.push({
          id: product.id,
          name: product.name,
          sku: product.sku,
          status: 'skipped',
          error: costUnknown.registerBlocked,
        });
        continue;
      }

      try {
        // Build Naver API payload
        const template = product.shipping_templates ?? product.supplier?.defaultShippingTemplate;
        const naverTemplateNo = template?.naverTemplateNo;

        const payload = buildNaverProductPayload(product as any, {
          deliveryFee: {
            deliveryFeeType: template?.freeThreshold ? 'CONDITIONAL_FREE' : 'PAID',
            baseFee: template?.shippingFee ?? 3000,
            freeConditionalAmount: template?.freeThreshold ?? undefined,
            deliveryFeePayType: 'PREPAID',
          },
          claimDeliveryInfo: {
            returnDeliveryFee: template?.returnFee ?? 6000,
            exchangeDeliveryFee: template?.exchangeFee ?? 6000,
            shippingAddressId,
            returnAddressId,
          },
        } as any);

        if (dryRun) {
          results.push({
            id: product.id,
            name: product.name,
            sku: product.sku,
            status: 'success',
            naverProductId: 'DRY_RUN',
          });
          continue;
        }

        // 검수 게이트(#311·ADR-0003) — P2. naverRequest 직전, 각 건별 판정.
        const gate = await assertPublishable(product.id);
        if (!gate.canPublish) {
          results.push({
            id: product.id,
            name: product.name,
            sku: product.sku,
            status: 'skipped',
            error: `발행 검수 미통과: ${[...gate.review.reasons, gate.supply.reason].filter(Boolean).join(', ')}`,
          });
          continue;
        }

        // Register on Naver
        const response = await naverRequest('POST', '/v2/products', payload);
        const naverProductId = (response as any)?.smartstoreChannelProductNo
          ?? (response as any)?.id
          ?? String(response);

        // Update local DB
        await prisma.product.update({
          where: { id: product.id },
          data: {
            naverProductId: String(naverProductId),
            status: 'ACTIVE',
            updatedAt: new Date(),
          },
        });

        // CAT-A: read-back needs the origin product number, not the channel one.
        const originProductNo = (response as any)?.originProductNo;
        const categoryWarning = originProductNo
          ? await readBackCategory(String(originProductNo), (payload as any).originProduct?.leafCategoryId, getProduct)
          : null;

        results.push({
          id: product.id,
          name: product.name,
          sku: product.sku,
          status: 'success',
          naverProductId: String(naverProductId),
          ...(categoryWarning ? { categoryWarning } : {}),
        });

        // Rate limit delay (skip for last item)
        if (i < products.length - 1) {
          await delay(RATE_LIMIT_DELAY);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        results.push({
          id: product.id,
          name: product.name,
          sku: product.sku,
          status: 'error',
          error: msg,
        });
      }
    }

    const successCount = results.filter(r => r.status === 'success').length;
    const errorCount = results.filter(r => r.status === 'error').length;
    const skippedCount = results.filter(r => r.status === 'skipped').length;

    // Discord notification
    if (successCount > 0 && !dryRun) {
      await sendDiscord('OPS_REPORT', '', [{
        title: ':package: Batch Registration Complete',
        description: `${successCount}/${products.length}개 상품 네이버 일괄 등록 완료`,
        color: errorCount > 0 ? 0xeab308 : 0x16a34a,
        fields: [
          { name: '성공', value: `${successCount}개`, inline: true },
          { name: '건너뜀', value: `${skippedCount}개`, inline: true },
          { name: '실패', value: `${errorCount}개`, inline: true },
          ...results.filter(r => r.status === 'success').slice(0, 5).map(r => ({
            name: r.sku,
            value: r.name.slice(0, 40),
            inline: false,
          })),
        ],
        footer: { text: '꽃틔움 가든 · 배치 등록' },
        timestamp: new Date().toISOString(),
      }]).catch(() => null);
    }

    return NextResponse.json({
      success: true,
      total: products.length,
      successCount,
      errorCount,
      skippedCount,
      dryRun: !!dryRun,
      results,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
