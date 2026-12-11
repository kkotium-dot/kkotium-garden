// src/components/studio/detail/DetailCanvasBoard.tsx
// ============================================================================
// Studio Step 2-B — 상세 캔버스 (center workspace).
//
// Design: docs/design/STUDIO_STEP2_DETAIL_DESIGN_2026-09-24.md §3, §6.
//   - Section cards in the builder's fixed block order (D-STUDIO-1):
//       ① hookPhrase  ② detail_images  ③ description  ④ aeo_content Q&A/FAQ
//     Inline editing; only detail images move relative to each other.
//   - "첫 컷으로 쓰기": suggestion button only, never automatic.
//   - Track B "외부 배너 끼워넣기": insert one image at a chosen position of
//     detail_images (no new column).
//   - 860 / 390 preview of the publish-builder output + HTML copy.
//   - Unsaved-change badge, save, revert, leave warning.
// State lives in useDetailCanvas (shared with the right-hand SeedInfoPanel).
// ============================================================================

'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  FilePlus2,
  ImagePlus,
  Loader2,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import s from './DetailCanvas.strings.ko.json';
import DetailPreviewFrame from './DetailPreviewFrame';
import {
  applyFirstCut,
  descriptionMarkup,
  insertImage,
  isHttpsImageUrl,
  moveImage,
  removeImage,
  type DetailDraft,
  type QaItem,
} from './detail-draft';
import type { DetailCanvasState } from './useDetailCanvas';

const PC_WIDTH = 860;
const MOBILE_WIDTH = 390;

const fmt = (t: string, vars: Record<string, string | number>) =>
  t.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

const card: CSSProperties = {
  background: 'var(--color-surface)',
  border: '1px solid var(--color-border)',
  borderRadius: 14,
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  fontSize: 13,
  color: 'var(--gp-ink-900)',
  background: '#fff',
  border: '1px solid var(--color-border)',
  borderRadius: 10,
  outline: 'none',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
};

const noticeStyle: CSSProperties = {
  margin: 0,
  display: 'flex',
  gap: 6,
  fontSize: 11.5,
  lineHeight: 1.6,
  color: '#92400e',
  background: '#FFFBEB',
  border: '1px solid #FDE68A',
  borderRadius: 10,
  padding: '8px 10px',
  wordBreak: 'keep-all',
};

function btn(kind: 'primary' | 'ghost' | 'quiet', disabled = false): CSSProperties {
  const base: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 5,
    padding: '6px 11px',
    borderRadius: 9,
    fontSize: 12,
    fontWeight: 700,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
    whiteSpace: 'nowrap',
  };
  if (kind === 'primary') return { ...base, border: 'none', background: 'var(--gp-red-500, #E62310)', color: '#fff' };
  if (kind === 'ghost') return { ...base, border: '1px solid var(--color-border)', background: '#fff', color: 'var(--gp-ink-700)' };
  return { ...base, border: 'none', background: 'transparent', color: 'var(--gp-ink-500)', padding: '4px 6px' };
}

function SectionCard({ title, hint, children, right }: { title: string; hint?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section style={card}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <h4 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--gp-ink-900)' }}>{title}</h4>
          {hint && <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--gp-ink-500)', lineHeight: 1.5, wordBreak: 'keep-all' }}>{hint}</p>}
        </div>
        {right}
      </header>
      {children}
    </section>
  );
}

// ── ② Detail images ─────────────────────────────────────────────────────────
function ImagesSection({
  draft,
  setDraft,
  mainImage,
  compositeImage,
}: {
  draft: DetailDraft;
  setDraft: DetailCanvasState['setDraft'];
  mainImage: string | null;
  compositeImage: string | null;
}) {
  const t = s.images;
  const list = draft.detailImages;
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [url, setUrl] = useState('');
  const [position, setPosition] = useState<number>(list.length);
  const [urlError, setUrlError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Keep the chosen position valid as the list changes (default = last).
  const lastLen = useRef(list.length);
  useEffect(() => {
    if (position > list.length || position === lastLen.current) setPosition(list.length);
    lastLen.current = list.length;
  }, [list.length, position]);

  const firstCutDone = !!mainImage && list[0] === mainImage;

  const insert = (u: string) => {
    setDraft((d) => ({ ...d, detailImages: insertImage(d.detailImages, u, position) }));
    setUrl('');
    setUrlError(false);
  };

  const onInsertUrl = () => {
    if (!isHttpsImageUrl(url)) {
      setUrlError(true);
      return;
    }
    insert(url.trim());
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadError(false);
    try {
      const form = new FormData();
      form.append('images', file);
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const json = await res.json().catch(() => null);
      const uploaded = Array.isArray(json?.urls) ? json.urls[0] : null;
      if (!res.ok || !json?.success || typeof uploaded !== 'string') throw new Error('upload failed');
      insert(uploaded);
    } catch {
      setUploadError(true);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <SectionCard title={t.title} hint={t.hint}>
      {compositeImage && (
        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--gp-ink-500)', background: 'var(--cream, #faf7f2)', padding: '6px 9px', borderRadius: 8 }}>
          {t.composite}
        </p>
      )}

      {list.length === 0 ? (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--gp-ink-500)' }}>{t.empty}</p>
      ) : (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.map((u, i) => {
            const w = widths[u];
            return (
              <li
                key={`${u}-${i}`}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 6, border: '1px solid var(--color-border)', borderRadius: 10, minWidth: 0 }}
              >
                <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--gp-ink-500)', width: 30, textAlign: 'center', flexShrink: 0 }}>
                  {fmt(t.index, { n: i + 1 })}
                </span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={u}
                  alt=""
                  onLoad={(e) => {
                    const nw = e.currentTarget.naturalWidth;
                    if (nw) setWidths((m) => (m[u] ? m : { ...m, [u]: nw }));
                  }}
                  style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 6, flexShrink: 0, background: 'var(--gp-pink-50)' }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: 'var(--gp-ink-500)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={u}>
                    {u.split('/').pop()}
                  </div>
                  {w ? (
                    <div style={{ fontSize: 11, marginTop: 2, color: w < PC_WIDTH ? '#b45309' : 'var(--gp-ink-500)', display: 'flex', alignItems: 'center', gap: 4 }}>
                      {w < PC_WIDTH && <AlertTriangle size={11} />}
                      {fmt(t.width, { w })}{w < PC_WIDTH ? ` · ${t.narrow}` : ''}
                    </div>
                  ) : null}
                </div>
                <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                  <button type="button" aria-label={t.moveUp} title={t.moveUp} disabled={i === 0}
                    onClick={() => setDraft((d) => ({ ...d, detailImages: moveImage(d.detailImages, i, -1) }))}
                    style={btn('quiet', i === 0)}>
                    <ChevronUp size={15} />
                  </button>
                  <button type="button" aria-label={t.moveDown} title={t.moveDown} disabled={i === list.length - 1}
                    onClick={() => setDraft((d) => ({ ...d, detailImages: moveImage(d.detailImages, i, 1) }))}
                    style={btn('quiet', i === list.length - 1)}>
                    <ChevronDown size={15} />
                  </button>
                  <button type="button" aria-label={t.remove} title={t.remove}
                    onClick={() => setDraft((d) => ({ ...d, detailImages: removeImage(d.detailImages, i) }))}
                    style={btn('quiet')}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* "첫 컷으로 쓰기" — suggestion only (owner decision 2026-12-09). */}
      {mainImage && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={firstCutDone}
            onClick={() => setDraft((d) => ({ ...d, detailImages: applyFirstCut(d.detailImages, mainImage) }))}
            style={btn('ghost', firstCutDone)}
          >
            <Star size={13} /> {t.firstCut}
          </button>
          <span style={{ fontSize: 11, color: 'var(--gp-ink-500)', flex: 1, minWidth: 180, lineHeight: 1.5 }}>
            {firstCutDone ? t.firstCutDone : t.firstCutHint}
          </span>
        </div>
      )}

      {/* Track B — external banner insert. */}
      <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--gp-ink-900)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <ImagePlus size={14} /> {t.insertTitle}
          </div>
          <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--gp-ink-500)' }}>{t.insertHint}</p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="url"
            value={url}
            placeholder={t.insertUrl}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onInsertUrl();
              }
            }}
            style={{ ...inputStyle, flex: '1 1 220px', width: 'auto' }}
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--gp-ink-700)' }}>
            {t.position}
            <select value={position} onChange={(e) => setPosition(Number(e.target.value))} style={{ ...inputStyle, width: 'auto', padding: '6px 8px' }}>
              <option value={0}>{t.posFirst}</option>
              {list.map((_, i) => (
                <option key={i} value={i + 1}>{fmt(t.posAfter, { n: i + 1 })}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={onInsertUrl} disabled={!url.trim()} style={btn('ghost', !url.trim())}>
            <Plus size={13} /> {t.insert}
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} style={btn('ghost', uploading)}>
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
            {uploading ? t.uploading : t.insertFile}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </div>
        {urlError && <p style={{ margin: 0, fontSize: 11.5, color: '#b91c1c' }}>{t.badUrl}</p>}
        {uploadError && <p style={{ margin: 0, fontSize: 11.5, color: '#b91c1c' }}>{t.uploadError}</p>}
      </div>
    </SectionCard>
  );
}

// ── ④ Q&A / FAQ ─────────────────────────────────────────────────────────────
function QaList({ label, items, onChange }: { label: string; items: QaItem[]; onChange: (next: QaItem[]) => void }) {
  const t = s.qna;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--gp-ink-700)' }}>{label}</div>
      {items.length === 0 && <p style={{ margin: 0, fontSize: 11.5, color: 'var(--gp-ink-500)' }}>{t.empty}</p>}
      {items.map((it, i) => {
        const incomplete = (it.q.trim() === '') !== (it.a.trim() === '');
        return (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 8, borderRadius: 10, background: 'var(--cream, #faf7f2)' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--gp-ink-500)', width: 16 }}>Q</span>
              <input
                value={it.q}
                placeholder={t.q}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))}
                style={inputStyle}
              />
              <button type="button" aria-label={t.remove} title={t.remove} onClick={() => onChange(items.filter((_, j) => j !== i))} style={btn('quiet')}>
                <Trash2 size={14} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--gp-ink-500)', width: 16, paddingTop: 8 }}>A</span>
              <textarea
                value={it.a}
                placeholder={t.a}
                rows={2}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))}
                style={{ ...inputStyle, resize: 'vertical', marginRight: 30 }}
              />
            </div>
            {incomplete && <p style={{ margin: '0 0 0 22px', fontSize: 11, color: '#b45309' }}>{t.incomplete}</p>}
          </div>
        );
      })}
      <div>
        <button type="button" onClick={() => onChange([...items, { q: '', a: '' }])} style={btn('ghost')}>
          <Plus size={13} /> {t.add}
        </button>
      </div>
    </div>
  );
}

// ── Preview ─────────────────────────────────────────────────────────────────
type DeviceMode = 'pc' | 'mobile' | 'both';

function PreviewSection({ state }: { state: DetailCanvasState }) {
  const t = s.preview;
  const [mode, setMode] = useState<DeviceMode>('pc');
  const [pcScale, setPcScale] = useState(1);
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'error'>('idle');
  const html = state.previewHtml;

  const copy = async () => {
    if (!html) return;
    try {
      await navigator.clipboard.writeText(html);
      setCopyState('ok');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
    }
  };

  const modes: Array<[DeviceMode, string, ReactNode]> = [
    ['pc', t.pc, <Monitor key="pc" size={13} />],
    ['mobile', t.mobile, <Smartphone key="m" size={13} />],
    ['both', t.both, <Columns2 key="b" size={13} />],
  ];

  return (
    <SectionCard
      title={t.title}
      hint={t.subtitle}
      right={
        <div style={{ display: 'flex', gap: 3, background: 'var(--gp-pink-50)', padding: 3, borderRadius: 10, flexShrink: 0 }}>
          {modes.map(([k, label, icon]) => {
            const active = mode === k;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={active}
                onClick={() => setMode(k)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 9px', borderRadius: 8, border: 'none', cursor: 'pointer',
                  fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap',
                  background: active ? '#fff' : 'transparent',
                  color: active ? 'var(--gp-red-600, #c81e0f)' : 'var(--gp-ink-500)',
                  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {icon} {label}
              </button>
            );
          })}
        </div>
      }
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => void copy()} disabled={!html} style={btn('ghost', !html)}>
          {copyState === 'ok' ? <Check size={13} /> : <Copy size={13} />}
          {copyState === 'ok' ? t.copied : t.copy}
        </button>
        <span style={{ fontSize: 11, color: 'var(--gp-ink-500)', flex: 1, minWidth: 200, lineHeight: 1.5 }}>{t.copyHint}</span>
      </div>
      {copyState === 'error' && <p style={{ margin: 0, fontSize: 11.5, color: '#b91c1c' }}>{t.copyError}</p>}

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--gp-ink-500)', minHeight: 16 }}>
        {state.previewLoading && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Loader2 size={12} className="animate-spin" /> {t.loading}
          </span>
        )}
        {state.dirty && <span>{t.unsavedNote}</span>}
        {mode === 'pc' && pcScale < 1 && <span>{fmt(t.scaled, { p: Math.round(pcScale * 100) })}</span>}
      </div>
      {state.draft && descriptionMarkup(state.draft.description) === 'seOne' && (
        <p style={noticeStyle}>
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{t.seOneNote}</span>
        </p>
      )}

      {state.previewError && !html ? (
        <p style={{ margin: 0, fontSize: 12, color: '#b91c1c' }}>{t.error}</p>
      ) : html ? (
        mode === 'both' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2.2fr) minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
            <DetailPreviewFrame html={html} width={PC_WIDTH} label={t.pc} />
            <DetailPreviewFrame html={html} width={MOBILE_WIDTH} label={t.mobile} />
          </div>
        ) : (
          <DetailPreviewFrame
            html={html}
            width={mode === 'pc' ? PC_WIDTH : MOBILE_WIDTH}
            label={mode === 'pc' ? t.pc : t.mobile}
            onScale={mode === 'pc' ? setPcScale : undefined}
          />
        )
      ) : null}
    </SectionCard>
  );
}

// ── Board ───────────────────────────────────────────────────────────────────
export default function DetailCanvasBoard({ state }: { state: DetailCanvasState }) {
  const b = s.board;
  const { draft, setDraft, dirty } = state;
  const markup = draft ? descriptionMarkup(draft.description) : 'none';

  if (state.loading && !draft) {
    return (
      <section style={{ ...card, flexDirection: 'row', alignItems: 'center', color: 'var(--gp-ink-500)', fontSize: 13 }}>
        <Loader2 size={16} className="animate-spin" /> {b.loading}
      </section>
    );
  }
  if (state.loadError || !draft) {
    return (
      <section style={card}>
        <p style={{ margin: 0, fontSize: 13, color: '#b91c1c' }}>{b.loadError}</p>
        <div>
          <button type="button" onClick={state.reload} style={btn('ghost')}>
            <RotateCcw size={13} /> {b.retry}
          </button>
        </div>
      </section>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      {/* Toolbar — sticky so save/revert stay reachable while scrolling. */}
      <section
        style={{
          ...card,
          position: 'sticky',
          top: 0,
          zIndex: 4,
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          boxShadow: dirty ? '0 4px 14px rgba(0,0,0,0.06)' : 'none',
        }}
      >
        <div style={{ flex: 1, minWidth: 200 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--gp-ink-900)' }}>{b.title}</h3>
          <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--gp-ink-500)', lineHeight: 1.5, wordBreak: 'keep-all' }}>{b.subtitle}</p>
        </div>
        <span
          style={{
            fontSize: 11.5, fontWeight: 800, padding: '4px 10px', borderRadius: 999, whiteSpace: 'nowrap',
            background: dirty ? '#FFF7ED' : 'var(--gp-pink-50)',
            color: dirty ? '#b45309' : 'var(--gp-ink-500)',
            border: `1px solid ${dirty ? '#FED7AA' : 'var(--color-border)'}`,
          }}
        >
          {dirty ? b.dirty : b.clean}
        </span>
        <button
          type="button"
          disabled={!dirty || state.saving}
          onClick={() => {
            if (window.confirm(b.revertConfirm)) state.revert();
          }}
          style={btn('ghost', !dirty || state.saving)}
        >
          <RotateCcw size={13} /> {b.revert}
        </button>
        <button type="button" disabled={!dirty || state.saving} onClick={() => void state.save()} style={btn('primary', !dirty || state.saving)}>
          {state.saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          {state.saving ? b.saving : b.save}
        </button>
        {state.saveState !== 'idle' && (
          <p
            role="status"
            style={{
              flexBasis: '100%', margin: 0, fontSize: 11.5, display: 'flex', alignItems: 'center', gap: 5,
              color: state.saveState === 'saved' ? '#15803D' : '#b91c1c',
            }}
          >
            {state.saveState === 'saved' ? <Check size={12} /> : <AlertTriangle size={12} />}
            {state.saveState === 'saved' ? b.saved : b.saveError}
          </p>
        )}
      </section>

      <SectionCard title={s.hook.title} hint={s.hook.hint}>
        <input
          value={draft.hookPhrase}
          placeholder={s.hook.placeholder}
          maxLength={200}
          onChange={(e) => setDraft((d) => ({ ...d, hookPhrase: e.target.value }))}
          style={inputStyle}
        />
      </SectionCard>

      <ImagesSection
        draft={draft}
        setDraft={setDraft}
        mainImage={state.seed?.mainImage ?? null}
        compositeImage={state.seed?.compositeImage ?? null}
      />

      <SectionCard
        title={s.description.title}
        hint={markup !== 'none' ? s.description.storeHint : s.description.hint}
        right={<span style={{ fontSize: 11, color: 'var(--gp-ink-500)', whiteSpace: 'nowrap' }}>{fmt(s.description.chars, { n: draft.description.length })}</span>}
      >
        {markup !== 'none' ? (
          <>
            {/* Q: imported store HTML -> read-only real render, no raw HTML editing */}
            <p style={{ margin: 0, fontSize: 12.5, fontWeight: 800, color: 'var(--gp-ink-900)' }}>{s.description.storeTitle}</p>
            <DetailPreviewFrame html={draft.description} width={PC_WIDTH} label={s.description.storeTitle} />
            <div>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(s.description.startNewConfirm)) setDraft((d) => ({ ...d, description: '' }));
                }}
                style={btn('primary')}
              >
                <FilePlus2 size={13} /> {s.description.startNew}
              </button>
            </div>
          </>
        ) : (
          <>
            {state.storeHtml && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11.5, color: 'var(--gp-ink-500)', flex: 1, minWidth: 180 }}>{s.description.keptNote}</span>
                <button
                  type="button"
                  onClick={() => {
                    const html = state.storeHtml;
                    if (html && window.confirm(s.description.restoreConfirm)) setDraft((d) => ({ ...d, description: html }));
                  }}
                  style={btn('ghost')}
                >
                  <RotateCcw size={13} /> {s.description.restoreStore}
                </button>
              </div>
            )}
            <textarea
              value={draft.description}
              placeholder={s.description.placeholder}
              rows={8}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
              style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.7 }}
            />
          </>
        )}
      </SectionCard>

      <SectionCard title={s.qna.title} hint={s.qna.hint}>
        <QaList label={s.qna.qnaLabel} items={draft.qna} onChange={(next) => setDraft((d) => ({ ...d, qna: next }))} />
        <QaList label={s.qna.faqLabel} items={draft.faq} onChange={(next) => setDraft((d) => ({ ...d, faq: next }))} />
      </SectionCard>

      <PreviewSection state={state} />
    </div>
  );
}
