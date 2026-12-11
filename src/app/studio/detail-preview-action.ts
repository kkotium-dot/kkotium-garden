'use server';

// src/app/studio/detail-preview-action.ts
// ============================================================================
// Studio Step 2-B — server-side detail preview (READ-ONLY).
//
// Renders the seller's unsaved canvas draft through the SAME publish builder
// that register/update use (product-builder.ts buildDetailContent), so the
// preview is the publish output (#295 single authority, design §3 "화면=발행물").
// It runs on the server because product-builder pulls the full category /
// origin tables (~460KB) that must not ship to the browser.
//
// Reads Product + StoreSettings only. Writes nothing, calls no Naver API.
// The store-wide notice slots mirror register/route.ts (DB value, else null —
// the register code-default constants are null too).
// ============================================================================

import { prisma } from '@/lib/prisma';
import {
  buildDetailContent,
  buildSeoInfo,
  pickProductName,
  type LocalProduct,
} from '@/lib/naver/product-builder';
import { resolveAdditionalImages } from '@/lib/products/gallery-images';

export interface DetailPreviewDraft {
  hookPhrase: string;
  detailImages: string[];
  description: string;
  qna: Array<{ q: string; a: string }>;
  faq: Array<{ q: string; a: string }>;
}

export interface DetailPreviewSeed {
  productName: string;
  sellerTags: string[];
  brand: string | null;
  material: string | null;
  color: string | null;
  size: string | null;
  mainImage: string | null;
  compositeImage: string | null;
}

export type DetailPreviewResult =
  | { ok: true; html: string; seed: DetailPreviewSeed }
  | { ok: false; error: string };

const MAX_TEXT = 20000;
const MAX_IMAGES = 60;
const MAX_QA = 40;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function cleanQa(raw: unknown): Array<{ q: string; a: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, MAX_QA)
    .map((x) => ({ q: str((x as { q?: unknown })?.q, 500).trim(), a: str((x as { a?: unknown })?.a, 3000).trim() }))
    .filter((x) => x.q && x.a);
}

const nonEmpty = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export async function buildDetailPreview(productId: string, draft: DetailPreviewDraft): Promise<DetailPreviewResult> {
  if (typeof productId !== 'string' || !productId) return { ok: false, error: 'productId required' };
  try {
    const db = await prisma.product.findUnique({ where: { id: productId } });
    if (!db) return { ok: false, error: 'product not found' };

    const images = Array.isArray(draft?.detailImages)
      ? draft.detailImages.slice(0, MAX_IMAGES).map((u) => str(u, 2000).trim()).filter(Boolean)
      : [];
    const qna = cleanQa(draft?.qna);
    const faq = cleanQa(draft?.faq);

    // Same mapping as register/route.ts step 4, then the draft overrides the
    // four canvas-owned columns.
    const product: LocalProduct = {
      ...db,
      additionalImages: resolveAdditionalImages(db),
      keywords: db.keywords as unknown,
      tags: db.tags as unknown,
      hookPhrase: str(draft?.hookPhrase, MAX_TEXT).trim() || null,
      detail_images: images,
      description: str(draft?.description, MAX_TEXT).trim() ? str(draft?.description, MAX_TEXT) : null,
      aeo_content: qna.length || faq.length ? { qna, faq } : null,
    } as LocalProduct;

    const notice = await prisma.storeSettings.findFirst({
      select: { noticeTopImageUrl: true, noticeTopText: true, noticeBottomImageUrl: true, noticeBottomText: true },
    });
    const html = buildDetailContent(product, {
      topImageUrl: notice?.noticeTopImageUrl ?? null,
      topText: notice?.noticeTopText ?? null,
      bottomImageUrl: notice?.noticeBottomImageUrl ?? null,
      bottomText: notice?.noticeBottomText ?? null,
    });

    const seo = buildSeoInfo(product);
    return {
      ok: true,
      html,
      seed: {
        productName: pickProductName(product),
        sellerTags: (seo?.sellerTags ?? []).map((t) => t.text),
        brand: nonEmpty(db.naver_brand) ?? nonEmpty(db.brand),
        material: nonEmpty(db.naver_material),
        color: nonEmpty(db.naver_color),
        size: nonEmpty(db.naver_size),
        mainImage: nonEmpty(db.mainImage),
        compositeImage: nonEmpty(db.detail_image_url),
      },
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
