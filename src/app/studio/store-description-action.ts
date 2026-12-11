'use server';

// src/app/studio/store-description-action.ts
// ============================================================================
// Q (2026-12-12) — keep the imported store detail HTML when the seller starts
// an app-format detail ("앱 형식으로 새로 만들기"). The original Naver
// SmartEditor HTML is written once to product_events (type
// DESC_STORE_ORIGINAL, oldValue = HTML) right before the first save that would
// replace it, so it can be restored later. Nothing goes to Naver; the Naver
// update path keeps the store-center detail by default anyway.
// ============================================================================

import { prisma } from '@/lib/prisma';

const EVENT_TYPE = 'DESC_STORE_ORIGINAL';

/** Store the original HTML once per product. Returns false if it could not be kept. */
export async function preserveStoreDescription(productId: string, html: string): Promise<boolean> {
  if (!productId || !html.trim()) return false;
  try {
    const existing = await prisma.productEvent.findFirst({
      where: { productId, type: EVENT_TYPE },
      select: { id: true },
    });
    if (existing) return true;
    await prisma.productEvent.create({
      data: { productId, type: EVENT_TYPE, oldValue: html, note: 'studio: store detail kept before app-format rewrite' },
    });
    return true;
  } catch {
    return false;
  }
}

/** The kept original store HTML, or null when none was kept. */
export async function loadStoreDescription(productId: string): Promise<string | null> {
  if (!productId) return null;
  try {
    const row = await prisma.productEvent.findFirst({
      where: { productId, type: EVENT_TYPE },
      orderBy: { createdAt: 'asc' },
      select: { oldValue: true },
    });
    return row?.oldValue ?? null;
  } catch {
    return null;
  }
}
