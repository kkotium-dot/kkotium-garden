import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdapter } from '@/lib/sources';
import { UNASSIGNED_SUPPLIER } from '@/lib/products/seller-code-parse';
import { resolveSourceInput, resolveFailureMessage } from '@/lib/sources/url-resolver';
import { SourceAdapterError, describeSourceError } from '@/lib/sources/source-adapter';
import { sourceErrorCopy } from '@/lib/sources/source-error-copy';
import { evaluateIntegrity, aggregateLevel } from '@/lib/option-integrity';

// Domeggook OpenAPI-based crawler.
// Replaces HTML scraping with the official API: https://domeggook.com/ssl/api/
// Docs: https://docs.channel.io/domeggook_api/ko
// Rate limit: 180/min, 15,000/day.
//
// As of Sprint 6.5 the parsing/networking logic now lives in
// src/lib/sources/domemae-adapter.ts. This route is a thin HTTP wrapper
// that preserves the existing external contract (request body { url } and
// response shape) so callers (/crawl page,
// DomemaeCrawler component) need no changes.

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const { url } = await request.json();
    if (!url?.trim()) {
      return NextResponse.json(
        { success: false, error: 'URL \uB610\uB294 \uC0C1\uD488\uBC88\uD638\uB97C \uC785\uB825\uD574\uC8FC\uC138\uC694' },
        { status: 400 },
      );
    }

    // P (2026-12-12): shared resolver — Domeggook URL/number or OwnerClan code.
    const resolved = resolveSourceInput(url);
    if (resolved.ok === false) {
      return NextResponse.json({ success: false, error: resolveFailureMessage(resolved.reason) }, { status: 400 });
    }
    const { platform, productNo } = resolved;
    const adapter = getAdapter(platform);
    if (!adapter) {
      return NextResponse.json({ success: false, error: `${platform} adapter not registered` }, { status: 500 });
    }

    // Delegate the heavy lifting to the adapter
    let detail;
    try {
      detail = await adapter.getItemDetail(productNo);
    } catch (e) {
      if (e instanceof SourceAdapterError) {
        // Map adapter errors to user-facing messages, preserving previous behavior
        if (e.kind === 'AuthFailed' && platform === 'DMM') {
          return NextResponse.json(
            {
              success: false,
              error:
                '\uB3C4\uB9E4\uAFB9 API Key\uAC00 \uC124\uC815\uB418\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4. \uB124\uC774\uBC84 \uAE30\uBCF8\uAC12 \uC124\uC815\uC5D0\uC11C API Key\uB97C \uC785\uB825\uD574\uC8FC\uC138\uC694.',
            },
            { status: 400 },
          );
        }
        if (platform === 'OWC') {
          // P: OwnerClan failures (auth / timeout / throttling / bad response)
          // surface the adapter reason; the caller can retry.
          // V (2026-12-12): plain copy on screen, the technical reason folded.
          console.error('[crawler-api] ownerclan error:', e.message);
          const copy = sourceErrorCopy('OWC', describeSourceError(e, 300), e.kind);
          return NextResponse.json(
            { success: false, error: copy.message, errorDetail: copy.detail, retriable: copy.retriable, platform: 'OWC' },
            { status: e.kind === 'AuthFailed' ? 400 : 502 },
          );
        }
        if (e.kind === 'BadResponse') {
          console.error('[crawler-api] adapter bad response:', e.message);
          return NextResponse.json(
            { success: false, error: `\uB3C4\uB9E4\uAFB9 API \uC624\uB958: ${e.message}` },
            { status: 400 },
          );
        }
        throw e; // unhandled adapter error -> outer catch
      }
      throw e;
    }

    if (!detail) {
      return NextResponse.json(
        { success: false, error: '\uC0C1\uD488\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4' },
        { status: 404 },
      );
    }

    // P (2026-12-12): OwnerClan vendor -> existing supplier row. Match by the
    // namespaced seller id, else by name on a supplier without one (then link
    // the id), the same order as H's auto-assign. Never creates a supplier here
    // (the poller's auto-assign does that once a product exists), so the
    // 씨앗심기 prefill lookup by seller id finds the supplier right away.
    if (platform === 'OWC' && detail.sellerId) {
      try {
        const bySeller = await prisma.supplier.findFirst({ where: { domeggookSellerId: detail.sellerId }, select: { id: true } });
        if (!bySeller && detail.sellerNick) {
          const byName = await prisma.supplier.findFirst({
            where: { name: detail.sellerNick, domeggookSellerId: null, NOT: { code: UNASSIGNED_SUPPLIER.code } },
            select: { id: true },
          });
          if (byName) await prisma.supplier.update({ where: { id: byName.id }, data: { domeggookSellerId: detail.sellerId } });
        }
      } catch (e) {
        console.error('[crawler-api] ownerclan supplier link failed:', e);
      }
    }

    console.log(
      `[crawler-api] no=${detail.productNo} | "${detail.name}" | ` +
        `supply=${detail.supplierPrice} | opts=${detail.options.length} | ` +
        `seller=${detail.sellerId}(${detail.sellerNick}) | stock=${detail.inventory}`,
    );

    // Persist sourcing snapshot. await ensures the write completes before the
    // serverless instance freezes on response return; .catch keeps it non-blocking
    // (a failed write is swallowed and never breaks the crawl response).
    //
    // UCE-11 트리아지 A-3 (2026-09-04): re-크롤링 같은 url을 여러 번 누르면
    // (가격 재확인 등) 매번 새 행이 INSERT돼 꿀통 꽃수레 히스토리에 동일
    // 상품의 SOURCED 스냅샷이 계속 쌓였다(#62 전상품공통). 아직 담기/발행으로
    // 진행되지 않은(=sourcing_status가 여전히 SOURCED인) 직전 행이 같은 url로
    // 있으면 그 행을 최신 크롤 데이터로 UPDATE, 없으면(최초 크롤 또는 이미
    // PENDING/REGISTERED로 진행된 이력이 있는 경우) 새 행을 INSERT — 이미
    // 진행된 이력 행은 절대 덮어쓰지 않는다.
    const updated = await prisma.$executeRaw`
      UPDATE crawl_logs SET
        name = ${detail.name}, supplier_price = ${detail.supplierPrice},
        images = ${JSON.stringify(detail.images)}::jsonb,
        options = ${JSON.stringify(detail.options)}::jsonb,
        status = 'success',
        seller_nick = ${detail.sellerNick}, seller_id = ${detail.sellerId},
        seller_rank = ${Number(detail.sellerRank)},
        category_name = ${detail.categoryName}, category_code = ${detail.categoryCode},
        inventory = ${Number(detail.inventory)}, ship_fee = ${Number(detail.shipFee)},
        can_merge = ${Boolean(detail.canMerge)},
        crawled_at = now()
      WHERE id = (
        SELECT id FROM crawl_logs
        WHERE url = ${detail.sourceUrl} AND sourcing_status = 'SOURCED'
        ORDER BY crawled_at DESC LIMIT 1
      )
    `.catch((e) => { console.error('[crawl-log-update]', e); return 0; });

    if (Number(updated) === 0) {
      await prisma.$executeRaw`
        INSERT INTO crawl_logs (
          id, url, name, supplier_price, images, options, status, source,
          seller_nick, seller_id, seller_rank, category_name, category_code,
          inventory, ship_fee, can_merge, sourcing_status
        ) VALUES (
          gen_random_uuid(),
          ${detail.sourceUrl},
          ${detail.name}, ${detail.supplierPrice},
          ${JSON.stringify(detail.images)}::jsonb,
          ${JSON.stringify(detail.options)}::jsonb,
          'success', 'single',
          ${detail.sellerNick}, ${detail.sellerId}, ${Number(detail.sellerRank)},
          ${detail.categoryName}, ${detail.categoryCode},
          ${Number(detail.inventory)}, ${Number(detail.shipFee)}, ${Boolean(detail.canMerge)},
          'SOURCED'
        )
      `.catch((e) => console.error('[crawl-log-insert]', e));
    }

    // Sprint 7 P0-A: integrity check (vacation + channel + options hash)
    const integrity = evaluateIntegrity({
      options: detail.options,
      status: detail.status,
      // P: the 도매매 supply-channel check is Domeggook-only (OwnerClan has no such channel).
      isOnSupply: platform === 'OWC' ? true : detail.isOnSupply,
    });
    const integrityLevel = aggregateLevel(integrity.flags);

    return NextResponse.json({
      success: true,
      data: {
        // Match the original response shape verbatim
        name: detail.name || '\uC0C1\uD488\uBA85\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4',
        supplierPrice: detail.supplierPrice,
        images: detail.images,
        options: detail.options,
        description: detail.description,
        sourceUrl: detail.sourceUrl,
        productNo: detail.productNo,
        inventory: detail.inventory,
        shipFee: detail.shipFee,
        canMerge: detail.canMerge,
        sellerNick: detail.sellerNick,
        sellerId: detail.sellerId,
        sellerRank: detail.sellerRank,
        categoryName: detail.categoryName,
        categoryCode: detail.categoryCode,
        country: detail.country,
        status: detail.status,
        isOnSupply: detail.isOnSupply,
        minQuantity: detail.minQuantity,
        // P: supplier platform of this item ('DMM' | 'OWC') for the prefill.
        platform,
        // Sprint 7 P0-A additive fields (existing consumers ignore safely)
        optionsHash: integrity.optionsHash,
        integrityFlags: integrity.flags,
        integrityLevel,
      },
      sessionAgeDays: 0,
      sessionWarning: null,
    });
  } catch (error: unknown) {
    console.error('[crawler-api] error:', error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : '\uD06C\uB864\uB9C1 \uC911 \uC624\uB958\uAC00 \uBC1C\uC0DD\uD588\uC2B5\uB2C8\uB2E4',
      },
      { status: 500 },
    );
  }
}
