// src/lib/store-image/formats.ts
// Store image maker v1: the three Kakao channel message image formats and the
// pure helpers that map a product to what a canvas needs. No DOM, no DB.
// Sizes follow the Kakao Business guide (docs/design/STORE_IMAGE_MAKER_DESIGN_2026-12-21.md).

export type StoreImageFormatKey = 'wide' | 'carousel' | 'listItem';

export interface StoreImageFormat {
  key: StoreImageFormatKey;
  width: number;
  height: number;
}

export const STORE_IMAGE_FORMATS: Record<StoreImageFormatKey, StoreImageFormat> = {
  wide: { key: 'wide', width: 800, height: 600 },
  carousel: { key: 'carousel', width: 800, height: 400 },
  listItem: { key: 'listItem', width: 800, height: 800 },
};

export const STORE_IMAGE_FORMAT_ORDER: StoreImageFormatKey[] = ['wide', 'carousel', 'listItem'];

export interface StoreImageProduct {
  id: string;
  name: string;
  salePrice: number;
  imageUrl: string;
  createdAt: string;
}

export const NEW_DAYS_DEFAULT = 14;
export const NEW_DAYS_MAX = 90;

/** Image to use: the app-hosted main image first, then the legacy field. */
export function pickStoreImage(p: { main_image_url: string | null; mainImage: string | null }): string | null {
  return p.main_image_url || p.mainImage || null;
}

export function clampDays(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return NEW_DAYS_DEFAULT;
  return Math.min(n, NEW_DAYS_MAX);
}

export function formatWon(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

/** Same-origin URL the canvas loads, so the drawing is never tainted. */
export function proxiedImageUrl(url: string): string {
  return `/api/store-images/image?url=${encodeURIComponent(url)}`;
}

/** Break text into at most maxLines lines that fit maxWidth; the last line ends with an ellipsis when cut. */
export function wrapLines(measure: (s: string) => number, text: string, maxWidth: number, maxLines: number): string[] {
  const chars = Array.from(text.trim());
  const lines: string[] = [];
  let cur = '';
  let i = 0;
  for (; i < chars.length; i++) {
    const next = cur + chars[i];
    if (measure(next) <= maxWidth || cur === '') {
      cur = next;
      continue;
    }
    lines.push(cur.trimEnd());
    cur = chars[i] === ' ' ? '' : chars[i];
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines) {
    if (cur) lines.push(cur.trimEnd());
    return lines;
  }
  const last = lines[maxLines - 1];
  let cut = Array.from(last);
  while (cut.length > 0 && measure(cut.join('') + '…') > maxWidth) cut.pop();
  lines[maxLines - 1] = cut.join('') + '…';
  return lines;
}
