// /api/weekly-report — Vercel Cron: Monday KST 08:00 (UTC Sunday 23:00)
// Sends #📊운영-리포트 weekly summary to Discord

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadDispositionVerdicts } from '@/lib/products/disposition-load';
import { calcHoneyScore } from '@/lib/honey-score';
import { productMarginInputs } from '@/lib/products/product-margin';
import { sendDiscord, buildWeeklyReportEmbed } from '@/lib/discord';
import { readSubstituteInfo, hasSubstitutePlan } from '@/lib/product-link';
import { kstDateLabel } from '@/lib/date/kst';


export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
    const weekLabel = `${kstDateLabel(weekAgo, { month: 'short', day: 'numeric' })} ~ ${kstDateLabel(now, { month: 'short', day: 'numeric' })}`;

    // All products stats
    const allProducts = await prisma.product.findMany({
      where: { status: { notIn: ['INACTIVE'] } },
      select: { id: true, name: true, status: true, salePrice: true, supplierPrice: true,
                naverCategoryCode: true, keywords: true, tags: true, mainImage: true,
                createdAt: true,
                shippingFee: true, shipping_fee_type: true, supplierShippingFee: true, freeShippingThreshold: true, instant_discount: true },
    });

    const totalProducts   = allProducts.length;
    const activeProducts  = allProducts.filter(p => p.status === 'ACTIVE').length;
    // #294/#293 — 주간 리포트도 판정 기준. status만 보면 공급처 단절이 빠진다.
    let pendingIdSet = new Set<string>();
    try {
      pendingIdSet = new Set(
        (await loadDispositionVerdicts()).filter(v => v.verdict.action !== 'NONE').map(v => v.productId),
      );
    } catch { /* best-effort(#82) — status 기준으로 degrade */ }
    const oosProducts     = allProducts.filter(
      p => p.status === 'OUT_OF_STOCK' || pendingIdSet.has(p.id),
    ).length;
    const newRegistered   = allProducts.filter(p => p.createdAt >= weekAgo).length;

    // Score all & find top
    const scored = allProducts
      .filter(p => p.salePrice > 0 && (p.supplierPrice ?? 0) > 0)
      .map(p => ({
        id: p.id, name: p.name,
        score: calcHoneyScore({
          salePrice: p.salePrice, supplierPrice: p.supplierPrice ?? 0,
          ...productMarginInputs(p),
          categoryId: p.naverCategoryCode ?? '', productName: p.name,
          keywords: Array.isArray(p.keywords) ? p.keywords as string[] : [],
          tags: Array.isArray(p.tags) ? p.tags as string[] : [],
          hasMainImage: !!p.mainImage,
        }).total,
      }));

    const avgHoneyScore = scored.length > 0
      ? Math.round(scored.reduce((a, p) => a + p.score, 0) / scored.length)
      : 0;
    const topProduct = scored.sort((a, b) => b.score - a.score)[0] ?? null;

    // OOS without a substitute plan (substitute_info — P4 #223, was the dead
    // product_alternatives table). Guarded reader degrades to no-plan on failure.
    const oosIds = allProducts.filter(p => p.status === 'OUT_OF_STOCK' || pendingIdSet.has(p.id)).map(p => p.id);
    let noAltOosCount = 0;
    if (oosIds.length > 0) {
      const subMap = await readSubstituteInfo(oosIds);
      noAltOosCount = oosIds.filter(id => !hasSubstitutePlan(subMap.get(id))).length;
    }

    // Price changes this week
    const priceChanges = await prisma.$queryRaw<{ count: string }[]>`
      SELECT COUNT(*)::text as count FROM supplier_price_log
      WHERE detected_at >= ${weekAgo}
    `.catch(() => [{ count: '0' }]);
    const priceChangeCount = parseInt((priceChanges[0]?.count ?? '0'), 10);

    const embed = buildWeeklyReportEmbed({
      weekLabel,
      totalProducts,
      activeProducts,
      oosProducts,
      newRegistered,
      avgHoneyScore,
      topProduct: topProduct ? { name: topProduct.name, score: topProduct.score } : undefined,
      noAltOosCount,
      priceChanges: priceChangeCount,
    });

    const result = await sendDiscord('OPS_REPORT', '', [embed]);

    return NextResponse.json({
      success: true,
      sent: result.ok,
      stats: { totalProducts, activeProducts, oosProducts, newRegistered, avgHoneyScore, noAltOosCount, priceChangeCount },
    });
  } catch (err) {
    console.error('[weekly-report]', err);
    return NextResponse.json({ success: false, error: String(err) }, { status: 500 });
  }
}

export const POST = GET;
