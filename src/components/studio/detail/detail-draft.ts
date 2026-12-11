// src/components/studio/detail/detail-draft.ts
// ============================================================================
// Studio Step 2-B (detail canvas) — PURE draft helpers.
//
// The canvas edits ONLY the four existing Product columns that the publish
// builder (product-builder.ts buildDetailContent) already renders, in its fixed
// block order: hookPhrase -> detail_images -> description -> aeo_content.
// No new column, no new publish path (#295). Saving goes through the same
// PUT /api/products {id, ...} that seed-planting uses.
//
// Block order is fixed by the builder (D-STUDIO-1, 2026-12-09): only the
// detail images move relative to each other.
// ============================================================================

export interface QaItem {
  q: string;
  a: string;
}

export interface DetailDraft {
  hookPhrase: string;
  detailImages: string[];
  description: string;
  qna: QaItem[];
  faq: QaItem[];
}

/** Raw product fields the draft is built from (GET /api/products/[id]). */
export interface DetailSourceProduct {
  hookPhrase?: string | null;
  detail_images?: unknown;
  description?: string | null;
  aeo_content?: unknown;
}

function toQaList(raw: unknown): QaItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is { q?: unknown; a?: unknown } => !!x && typeof x === 'object')
    .map((x) => ({ q: typeof x.q === 'string' ? x.q : '', a: typeof x.a === 'string' ? x.a : '' }));
}

export function draftFromProduct(p: DetailSourceProduct): DetailDraft {
  const aeo = p.aeo_content && typeof p.aeo_content === 'object' ? (p.aeo_content as Record<string, unknown>) : {};
  return {
    hookPhrase: typeof p.hookPhrase === 'string' ? p.hookPhrase : '',
    detailImages: Array.isArray(p.detail_images)
      ? (p.detail_images as unknown[]).filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      : [],
    description: typeof p.description === 'string' ? p.description : '',
    qna: toQaList(aeo.qna),
    faq: toQaList(aeo.faq),
  };
}

/** Stable comparison key — dirty when it differs from the loaded original. */
export function draftKey(d: DetailDraft): string {
  return JSON.stringify([d.hookPhrase, d.detailImages, d.description, d.qna, d.faq]);
}

/** Only complete pairs reach the builder (it renders q and a together). */
export function completeQa(list: QaItem[]): QaItem[] {
  return list
    .map((x) => ({ q: x.q.trim(), a: x.a.trim() }))
    .filter((x) => x.q.length > 0 && x.a.length > 0);
}

/**
 * aeo_content value to persist. Unknown keys of the stored object are kept
 * (e.g. future generator metadata) so a manual edit never drops them. Returns
 * null when there is nothing left — the builder then emits no Q&A block.
 */
export function aeoContentForSave(d: DetailDraft, original: unknown): Record<string, unknown> | null {
  const qna = completeQa(d.qna);
  const faq = completeQa(d.faq);
  const base = original && typeof original === 'object' && !Array.isArray(original)
    ? { ...(original as Record<string, unknown>) }
    : {};
  if (qna.length === 0 && faq.length === 0) {
    delete base.qna;
    delete base.faq;
    return Object.keys(base).length > 0 ? base : null;
  }
  return { ...base, qna, faq };
}

/**
 * PUT /api/products body. Empty strings become null so the builder skips the
 * block (it renders hookPhrase/description only when truthy).
 */
export function savePayload(productId: string, d: DetailDraft, originalAeo: unknown) {
  return {
    id: productId,
    hookPhrase: d.hookPhrase.trim() || null,
    detail_images: d.detailImages,
    description: d.description.trim() ? d.description : null,
    aeo_content: aeoContentForSave(d, originalAeo),
  };
}

// ── Image list operations (detail images only; block order stays fixed) ─────

export function moveImage(list: string[], index: number, delta: -1 | 1): string[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function removeImage(list: string[], index: number): string[] {
  return list.filter((_, i) => i !== index);
}

/** Insert at a position (0 = first, list.length = last). */
export function insertImage(list: string[], url: string, position: number): string[] {
  const at = Math.max(0, Math.min(position, list.length));
  return [...list.slice(0, at), url, ...list.slice(at)];
}

/**
 * "첫 컷으로 쓰기" — the representative thumbnail becomes the first detail
 * image. If it is already in the list it moves to the front (no duplicate).
 * Never applied automatically (owner decision 2026-12-09).
 */
export function applyFirstCut(list: string[], mainImage: string): string[] {
  const url = mainImage.trim();
  if (!url) return list;
  return [url, ...list.filter((u) => u !== url)];
}

export function isHttpsImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

// ── Imported store HTML in description ──────────────────────────────────────
// Products imported from the Naver store keep the store's detail HTML in the
// description column (measured 2026-12-11: 380 of 381 descriptions, 377 of them
// SmartEditor ONE). The publish builder escapes this column, so the preview
// honestly shows the markup as text; the canvas explains it instead of hiding it.
// Markers match update/route.ts isSmartEditorOneDetail (STUDIO 2-A).

export type DescriptionMarkup = 'none' | 'html' | 'seOne';

export function descriptionMarkup(description: string): DescriptionMarkup {
  if (/se-main-container|SE_DOC_HEADER_START|class="se-viewer/.test(description)) return 'seOne';
  if (/<\s*(img|div|p|br|span|table|center|h[1-6])\b/i.test(description)) return 'html';
  return 'none';
}

// ── Keyword coverage (right panel) ──────────────────────────────────────────

const squash = (t: string) => t.toLowerCase().replace(/\s+/g, '');

/** Text of blocks ③④ — the copy the seller writes in the canvas. */
export function coverageText(d: DetailDraft): string {
  const qa = [...d.qna, ...d.faq].map((x) => `${x.q} ${x.a}`).join(' ');
  return `${d.description} ${qa}`;
}

/** True when the term appears in the text, ignoring spaces and case. */
export function termCovered(term: string, text: string): boolean {
  const t = squash(term);
  return t.length > 0 && squash(text).includes(t);
}
