// src/lib/store-image/formats.ts
// Store image maker v1: the Kakao channel message image formats and the pure
// helpers that map a product to what a canvas needs. No DOM, no DB.
// Sizes follow the Kakao Business guide (docs/design/STORE_IMAGE_MAKER_DESIGN_2026-12-21.md).

export type ProductFormatKey = 'wide' | 'carousel' | 'listItem';
/** Single images that are not one-per-product. */
export type NoticeFormatKey = 'listHead' | 'shipping' | 'coupon';
/** One image listing the newest products as three waiting tickets. */
export type QueueFormatKey = 'queue';
export type StoreImageFormatKey = ProductFormatKey | NoticeFormatKey | QueueFormatKey;

export interface StoreImageFormat {
  key: StoreImageFormatKey;
  width: number;
  height: number;
}

export const STORE_IMAGE_FORMATS: Record<StoreImageFormatKey, StoreImageFormat> = {
  wide: { key: 'wide', width: 800, height: 600 },
  queue: { key: 'queue', width: 800, height: 800 },
  carousel: { key: 'carousel', width: 800, height: 400 },
  listItem: { key: 'listItem', width: 800, height: 800 },
  listHead: { key: 'listHead', width: 800, height: 400 },
  shipping: { key: 'shipping', width: 800, height: 600 },
  coupon: { key: 'coupon', width: 800, height: 600 },
};

export const STORE_IMAGE_FORMAT_ORDER: StoreImageFormatKey[] = ['wide', 'queue', 'carousel', 'listHead', 'listItem', 'shipping', 'coupon'];

export function isNoticeFormat(k: StoreImageFormatKey): k is NoticeFormatKey {
  return k === 'listHead' || k === 'shipping' || k === 'coupon';
}

/** What the seller types for the shipping notice and the coupon. */
export interface NoticeInput {
  orderItem: string;
  shippedOn: string;
  percent: string;
  period: string;
}

export const EMPTY_NOTICE: NoticeInput = { orderItem: '', shippedOn: '', percent: '', period: '' };

/** A notice is saved only with real values, never with blanks. */
export function isNoticeReady(k: NoticeFormatKey, v: NoticeInput): boolean {
  if (k === 'shipping') return !!v.orderItem.trim() && !!v.shippedOn.trim();
  if (k === 'coupon') {
    const n = Number(v.percent);
    return Number.isInteger(n) && n >= 1 && n <= 99 && !!v.period.trim();
  }
  return true;
}

export const QUEUE_SIZE = 3;

/** Text shown where a real value does not exist, so no ticket is left blank. */
export interface QueuePlaceholders {
  name: string;
  nextName: string;
  price: string;
}

export interface QueueRow {
  number: string;
  name: string;
  price: string;
  nameMissing: boolean;
  priceMissing: boolean;
}

/** Always QUEUE_SIZE tickets, numbered 01.., from the first products of the list. */
export function queueRows(items: StoreImageProduct[], text: QueuePlaceholders): QueueRow[] {
  return Array.from({ length: QUEUE_SIZE }, (_, i) => {
    const p: StoreImageProduct | undefined = items[i];
    const name = p?.name.trim() ?? '';
    const hasPrice = !!p && Number.isFinite(p.salePrice) && p.salePrice > 0;
    return {
      number: String(i + 1).padStart(2, '0'),
      name: name || (p ? text.name : text.nextName),
      price: hasPrice ? formatWon(p.salePrice) : text.price,
      nameMissing: !name,
      priceMissing: !hasPrice,
    };
  });
}

/** Carousel cards are numbered within groups of this size (STORE-IMG-1 = A). */
export const CAROUSEL_GROUP = 6;

/** Number of card `index` (0-based) inside its group, and that group's size. */
export function cardPosition(index: number, count: number, group = CAROUSEL_GROUP): { number: number; total: number } {
  const start = Math.floor(index / group) * group;
  return { number: index - start + 1, total: Math.min(group, count - start) };
}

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
