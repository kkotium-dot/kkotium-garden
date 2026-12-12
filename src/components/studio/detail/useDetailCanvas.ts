// src/components/studio/detail/useDetailCanvas.ts
// ============================================================================
// Studio Step 2-B — one state owner for the detail canvas (center board) and
// the seed-info panel (right tower), so both read the same unsaved draft.
//
// Load:    GET /api/products/[id]
// Preview: buildDetailPreview server action (publish builder, read-only),
//          debounced on every draft change.
// Save:    PUT /api/products {id, hookPhrase, detail_images, description,
//          aeo_content} — the seed-planting save path. Nothing goes to Naver.
// ============================================================================

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { broadcastProductMutated } from '@/lib/events/product-mutated';
import { buildDetailPreview, type DetailPreviewSeed } from '@/app/studio/detail-preview-action';
import { loadStoreDescription, preserveStoreDescription } from '@/app/studio/store-description-action';
import s from './DetailCanvas.strings.ko.json';
import { descriptionMarkup, draftFromProduct, draftKey, savePayload, type DetailDraft } from './detail-draft';

const PREVIEW_DEBOUNCE_MS = 450;

// ── Leave guard: tab close/reload + in-app link clicks while dirty ──────────
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href') ?? '';
      if (href.startsWith('#')) return;
      if (!window.confirm(s.board.leaveConfirm)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);
}

export interface DetailCanvasState {
  productId: string | null;
  loading: boolean;
  loadError: boolean;
  reload: () => void;
  draft: DetailDraft | null;
  setDraft: (updater: (d: DetailDraft) => DetailDraft) => void;
  dirty: boolean;
  saving: boolean;
  saveState: 'idle' | 'saved' | 'error';
  save: () => Promise<boolean>;
  revert: () => void;
  previewHtml: string | null;
  previewLoading: boolean;
  previewError: boolean;
  seed: DetailPreviewSeed | null;
  /** Q: imported store detail HTML this product had — loaded description if it is
   *  store HTML, else the copy kept in product_events. null when there is none. */
  storeHtml: string | null;
}

export function useDetailCanvas(productId: string | null): DetailCanvasState {
  const [original, setOriginal] = useState<DetailDraft | null>(null);
  const [originalAeo, setOriginalAeo] = useState<unknown>(null);
  const [draft, setDraftState] = useState<DetailDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'error'>('idle');
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [seed, setSeed] = useState<DetailPreviewSeed | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [keptStoreHtml, setKeptStoreHtml] = useState<string | null>(null);
  const previewSeq = useRef(0);

  useEffect(() => {
    if (!productId) {
      setOriginal(null);
      setDraftState(null);
      setSeed(null);
      setPreviewHtml(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    setSaveState('idle');
    (async () => {
      try {
        const res = await fetch(`/api/products/${encodeURIComponent(productId)}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const p = json.product ?? json.data ?? json;
        if (cancelled) return;
        const d = draftFromProduct(p ?? {});
        setOriginal(d);
        setOriginalAeo(p?.aeo_content ?? null);
        setDraftState(d);
        const kept = await loadStoreDescription(productId);
        if (!cancelled) setKeptStoreHtml(kept);
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [productId, reloadTick]);

  // Debounced preview through the publish builder. A sequence number drops
  // stale responses when the seller keeps typing.
  useEffect(() => {
    if (!productId || !draft) return;
    const seq = ++previewSeq.current;
    setPreviewLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await buildDetailPreview(productId, draft);
        if (seq !== previewSeq.current) return;
        if (r.ok) {
          setPreviewHtml(r.html);
          setSeed(r.seed);
          setPreviewError(false);
        } else {
          setPreviewError(true);
        }
      } catch {
        if (seq === previewSeq.current) setPreviewError(true);
      } finally {
        if (seq === previewSeq.current) setPreviewLoading(false);
      }
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [productId, draft]);

  const dirty = useMemo(
    () => !!original && !!draft && draftKey(original) !== draftKey(draft),
    [original, draft],
  );

  const setDraft = useCallback((updater: (d: DetailDraft) => DetailDraft) => {
    setDraftState((d) => (d ? updater(d) : d));
    setSaveState('idle');
  }, []);

  const save = useCallback(async () => {
    if (!productId || !draft || !dirty) return false;
    setSaving(true);
    setSaveState('idle');
    try {
      // Q: replacing imported store HTML -> keep the original first; if it
      // cannot be kept, do not save (never lose the store detail silently).
      if (original && descriptionMarkup(original.description) !== 'none' && draft.description !== original.description) {
        const kept = await preserveStoreDescription(productId, original.description);
        if (!kept) throw new Error('store detail could not be kept');
        setKeptStoreHtml((k) => k ?? original.description);
      }
      const body = savePayload(productId, draft, originalAeo);
      const res = await fetch('/api/products', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) throw new Error(json?.error || `HTTP ${res.status}`);
      // Re-derive from what the server stored so "dirty" compares against truth.
      const stored = draftFromProduct(json.product ?? body);
      setOriginal(stored);
      setOriginalAeo(json.product?.aeo_content ?? body.aeo_content);
      setDraftState(stored);
      setSaveState('saved');
      broadcastProductMutated(productId, 'detail-canvas');
      return true;
    } catch {
      setSaveState('error');
      return false;
    } finally {
      setSaving(false);
    }
  }, [productId, draft, dirty, originalAeo, original]);

  const revert = useCallback(() => {
    if (original) setDraftState(original);
    setSaveState('idle');
  }, [original]);

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  // Active wherever the state lives (page level), so it also covers unsaved
  // edits while the seller is on another step.
  useLeaveGuard(dirty);

  return {
    productId,
    loading,
    loadError,
    reload,
    draft,
    setDraft,
    dirty,
    saving,
    saveState,
    save,
    revert,
    previewHtml,
    previewLoading,
    previewError,
    seed,
    storeHtml: original && descriptionMarkup(original.description) !== 'none' ? original.description : keptStoreHtml,
  };
}
