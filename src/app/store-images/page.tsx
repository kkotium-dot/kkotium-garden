'use client';
// src/app/store-images/page.tsx
// ============================================================================
// Store image maker v1 (2026-12-21): canvases for the Kakao channel message
// image formats. Product formats are filled from the chosen products (name,
// price, main image); the wide list first cell, shipping notice and coupon are
// single images (the last two from typed values). The queue format is one image
// of three numbered tickets from the first three chosen products. The list starts from products registered within N days (default 14)
// and can be edited: add by name search, remove with one click. PNG is drawn and
// saved in the browser only. The look follows concept board v8 #kakao.
// Data: GET /api/store-images/products. Read only.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react';
import { ImageDown, Plus, X, RefreshCw } from 'lucide-react';
import t from './strings.ko.json';
import {
  STORE_IMAGE_FORMATS,
  STORE_IMAGE_FORMAT_ORDER,
  NEW_DAYS_DEFAULT,
  NEW_DAYS_MAX,
  EMPTY_NOTICE,
  cardPosition,
  isNoticeFormat,
  isNoticeReady,
  queueRows,
  QUEUE_SIZE,
  type NoticeInput,
  type StoreImageFormatKey,
  type StoreImageProduct,
} from '@/lib/store-image/formats';
import { renderStoreImage, saveCanvasPng, type RenderJob } from '@/lib/store-image/render-canvas';

interface Resp {
  success: boolean;
  error?: string;
  items?: StoreImageProduct[];
}

const fill = (s: string, v: Record<string, string | number>) =>
  Object.entries(v).reduce((acc, [k, x]) => acc.split(`{${k}}`).join(String(x)), s);

function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
}

function StoreCanvas({ job, id, onReady }: {
  job: RenderJob;
  id: string;
  onReady: (id: string, el: HTMLCanvasElement | null) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const f = STORE_IMAGE_FORMATS[job.key];
  // The job object is new on every page render, so redraw only when its content changes.
  const stable = JSON.stringify(job);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    // Draw off screen first: an older, slower render must not paint over a newer one.
    const off = document.createElement('canvas');
    renderStoreImage(off, JSON.parse(stable) as RenderJob).then(() => {
      if (!live) return;
      el.width = off.width;
      el.height = off.height;
      el.getContext('2d')?.drawImage(off, 0, 0);
      onReady(id, el);
    });
    return () => { live = false; onReady(id, null); };
  }, [stable, id, onReady]);
  return (
    <canvas
      ref={ref}
      width={f.width}
      height={f.height}
      className="w-full h-auto border border-gray-200 rounded-lg bg-white"
      style={{ aspectRatio: `${f.width} / ${f.height}` }}
    />
  );
}

export default function StoreImagesPage() {
  const [days, setDays] = useState(NEW_DAYS_DEFAULT);
  const [items, setItems] = useState<StoreImageProduct[]>([]);
  const [format, setFormat] = useState<StoreImageFormatKey>('wide');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [emptyAuto, setEmptyAuto] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<StoreImageProduct[] | null>(null);
  const [input, setInput] = useState<NoticeInput>(EMPTY_NOTICE);
  const canvases = useRef<Map<string, HTMLCanvasElement>>(new Map());

  const onReady = useCallback((id: string, el: HTMLCanvasElement | null) => {
    if (el) canvases.current.set(id, el);
    else canvases.current.delete(id);
  }, []);

  const loadNew = useCallback(async (d: number) => {
    setLoading(true);
    setErr(null);
    try {
      const r: Resp = await fetch(`/api/store-images/products?days=${d}`).then((x) => x.json());
      if (!r.success) throw new Error(r.error ?? 'error');
      setItems(r.items ?? []);
      setEmptyAuto((r.items ?? []).length === 0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadNew(NEW_DAYS_DEFAULT); }, [loadNew]);

  const search = useCallback(async (text: string) => {
    if (!text.trim()) { setFound(null); return; }
    try {
      const r: Resp = await fetch(`/api/store-images/products?q=${encodeURIComponent(text.trim())}`).then((x) => x.json());
      setFound(r.success ? r.items ?? [] : []);
    } catch {
      setFound([]);
    }
  }, []);

  const addItem = (p: StoreImageProduct) => setItems((cur) => (cur.some((c) => c.id === p.id) ? cur : [...cur, p]));
  const removeItem = (id: string) => setItems((cur) => cur.filter((c) => c.id !== id));

  const fileFor = (p: StoreImageProduct) => fill(t.fileName, { format, name: safeName(p.name) });
  const saveOne = async (p: StoreImageProduct) => {
    const el = canvases.current.get(p.id);
    if (el) await saveCanvasPng(el, fileFor(p));
  };
  const notice = isNoticeFormat(format) ? format : null;
  const noticeReady = notice ? isNoticeReady(notice, input) : false;
  const saveNotice = async () => {
    const el = canvases.current.get(format);
    if (el) await saveCanvasPng(el, fill(t.noticeFileName, { format }));
  };
  const jobFor = (p: StoreImageProduct, i: number): RenderJob | null => {
    if (isNoticeFormat(format) || format === 'queue') return null;
    const pos = format === 'carousel' ? cardPosition(i, items.length) : { number: i + 1, total: items.length };
    return { key: format, product: p, ...pos };
  };
  const queue = format === 'queue';
  const saveQueue = async () => {
    const el = canvases.current.get('queue');
    if (el) await saveCanvasPng(el, fill(t.noticeFileName, { format: 'queue' }));
  };
  const field = (k: keyof NoticeInput, label: string, placeholder: string) => (
    <label className="flex flex-col gap-1 text-xs text-gray-500">
      {label}
      <input
        value={input[k]}
        onChange={(e) => setInput((cur) => ({ ...cur, [k]: e.target.value }))}
        placeholder={placeholder}
        className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-800"
      />
    </label>
  );
  const saveAll = async () => {
    for (const p of items) {
      await saveOne(p);
      await new Promise((r) => setTimeout(r, 250));
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-white border-b border-gray-200 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ImageDown size={16} style={{ color: '#E0457B' }} />
            <h1 className="text-lg font-bold text-gray-900">{t.title}</h1>
            <span className="text-xs bg-pink-50 text-pink-700 font-semibold px-2.5 py-0.5 rounded-full">{fill(t.selected, { n: items.length })}</span>
          </div>
          <button
            onClick={saveAll}
            disabled={notice !== null || queue || items.length === 0}
            className="px-3 py-2 text-xs text-white rounded-lg disabled:opacity-40"
            style={{ background: '#E0457B' }}
          >
            {t.saveAll}
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-5 space-y-4">
        <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
          <p className="text-sm text-gray-700">{t.subtitle}</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-gray-500 flex items-center gap-2">
              {t.daysLabel}
              <input
                type="number"
                min={1}
                max={NEW_DAYS_MAX}
                value={days}
                onChange={(e) => setDays(Math.max(1, Math.min(NEW_DAYS_MAX, Number(e.target.value) || 1)))}
                className="w-16 px-2 py-1 border border-gray-200 rounded-lg text-sm"
              />
            </label>
            <button
              onClick={() => loadNew(days)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs text-gray-500 border border-gray-200 rounded-lg hover:bg-gray-50"
            >
              <RefreshCw size={12} />{t.reload}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {STORE_IMAGE_FORMAT_ORDER.map((k) => (
              <button
                key={k}
                onClick={() => setFormat(k)}
                className={`px-3 py-1.5 text-xs rounded-full border ${format === k ? 'bg-pink-50 border-pink-300 text-pink-700 font-semibold' : 'border-gray-200 text-gray-500'}`}
              >
                {t.format[k]}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <input
              value={q}
              onChange={(e) => { setQ(e.target.value); void search(e.target.value); }}
              placeholder={t.searchPlaceholder}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm"
            />
            {found && found.length === 0 && <p className="text-xs text-gray-400">{t.searchNone}</p>}
            {found && found.length > 0 && (
              <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg max-h-60 overflow-auto">
                {found.map((p) => {
                  const has = items.some((c) => c.id === p.id);
                  return (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                      <span className="truncate text-gray-800">{p.name}</span>
                      <button
                        onClick={() => addItem(p)}
                        disabled={has}
                        className="flex items-center gap-1 text-xs px-2 py-1 border border-gray-200 rounded-lg disabled:opacity-40"
                      >
                        <Plus size={12} />{has ? t.added : t.add}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {notice && (
          <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 max-w-xl">
            {notice === 'shipping' && (
              <div className="grid gap-3 sm:grid-cols-2">
                {field('orderItem', t.orderItem, t.orderItemHint)}
                {field('shippedOn', t.shippedOn, t.shippedOnHint)}
              </div>
            )}
            {notice === 'coupon' && (
              <div className="grid gap-3 sm:grid-cols-2">
                {field('percent', t.percent, t.percentHint)}
                {field('period', t.period, t.periodHint)}
              </div>
            )}
            <StoreCanvas job={{ key: notice, notice: input }} id={notice} onReady={onReady} />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-gray-500">{noticeReady ? '' : t.needValues}</p>
              <button onClick={saveNotice} disabled={!noticeReady} className="px-2.5 py-1 text-xs text-white rounded-lg disabled:opacity-40" style={{ background: '#E0457B' }}>{t.save}</button>
            </div>
          </div>
        )}

        {!notice && loading && <p className="text-sm text-gray-400 text-center py-6">{t.loading}</p>}
        {!notice && err && <p className="text-sm text-red-600 text-center py-6">{t.error} · {err}</p>}
        {!notice && !loading && !err && items.length === 0 && (
          <p className="text-sm text-gray-500 text-center py-10 bg-white border border-gray-200 rounded-2xl">
            {emptyAuto ? fill(t.emptyAuto, { days }) : t.emptyList}
          </p>
        )}

        {queue && !loading && !err && items.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 max-w-xl">
            <StoreCanvas job={{ key: 'queue', rows: queueRows(items, t.queue) }} id="queue" onReady={onReady} />
            <ul className="divide-y divide-gray-100">
              {items.slice(0, QUEUE_SIZE).map((p, i) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-xs text-gray-600">
                  <span className="truncate">{String(i + 1).padStart(2, '0')} · {p.name}</span>
                  <button onClick={() => removeItem(p.id)} className="flex flex-shrink-0 items-center gap-1 px-2.5 py-1 text-gray-500 border border-gray-200 rounded-lg"><X size={12} />{t.remove}</button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-gray-500">{t.queueHint}</p>
              <button onClick={saveQueue} className="flex-shrink-0 px-2.5 py-1 text-xs text-white rounded-lg" style={{ background: '#E0457B' }}>{t.save}</button>
            </div>
          </div>
        )}

        <div className={`grid gap-4 ${format === 'listItem' ? 'sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
          {!notice && !queue && items.map((p, i) => (
            <div key={p.id} className="bg-white border border-gray-200 rounded-2xl p-3 space-y-2">
              <StoreCanvas job={jobFor(p, i)!} id={p.id} onReady={onReady} />
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-gray-600 truncate">{p.name}</p>
                <div className="flex gap-2 flex-shrink-0">
                  <button onClick={() => saveOne(p)} className="px-2.5 py-1 text-xs text-white rounded-lg" style={{ background: '#E0457B' }}>{t.save}</button>
                  <button onClick={() => removeItem(p.id)} className="flex items-center gap-1 px-2.5 py-1 text-xs text-gray-500 border border-gray-200 rounded-lg"><X size={12} />{t.remove}</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
