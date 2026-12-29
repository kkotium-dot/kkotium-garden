// src/components/studio/detail/SeedInfoPanel.tsx
// ============================================================================
// Studio Step 2-B — right tower "씨앗심기 정보 반영" (READ-ONLY).
//
// Seed-planting owns product info and SEO (design §A); the studio only shows
// the confirmed values as badges plus whether each search tag already appears
// in the canvas copy (③ description + ④ Q&A). Values come from the preview
// server action, which uses the publish builder's own pickProductName /
// buildSeoInfo, so the badges equal what Naver receives. Editing deep-links to
// seed-planting (/products/new?edit={id}&focus=seo).
// ============================================================================

'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { CheckCircle2, CircleDashed, ExternalLink, Loader2 } from 'lucide-react';
import s from './DetailCanvas.strings.ko.json';
import StudioWindow from '@/components/studio/atelier/StudioWindow';
import { coverageText, termCovered } from './detail-draft';
import type { DetailCanvasState } from './useDetailCanvas';

const fmt = (t: string, vars: Record<string, string | number>) =>
  t.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

const label: CSSProperties = { fontSize: 11.5, fontWeight: 800, color: 'var(--gd-ink)', margin: 0 };
const hint: CSSProperties = { fontSize: 11, color: 'var(--gd-ink-62)', margin: '2px 0 0', lineHeight: 1.5, wordBreak: 'keep-all' };

export default function SeedInfoPanel({ state }: { state: DetailCanvasState }) {
  const t = s.seed;
  const seed = state.seed;
  const productId = state.productId;

  const text = state.draft ? coverageText(state.draft) : '';
  const tags = seed?.sellerTags ?? [];
  const covered = tags.map((tag) => termCovered(tag, text));
  const hit = covered.filter(Boolean).length;

  const attrs: Array<[string, string | null]> = seed
    ? [
        [t.brand, seed.brand],
        [t.material, seed.material],
        [t.color, seed.color],
        [t.size, seed.size],
      ]
    : [];

  return (
    <StudioWindow title={t.title}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, padding: 16 }}>
      <header>
        <p style={hint}>{t.subtitle}</p>
        {productId && (
          <Link
            href={`/products/new?edit=${encodeURIComponent(productId)}&focus=seo`}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 8,
              fontSize: 12, fontWeight: 700, color: 'var(--gd-red)', textDecoration: 'none',
            }}
          >
            <ExternalLink size={12} /> {t.edit}
          </Link>
        )}
      </header>

      {!seed ? (
        <p style={{ ...hint, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Loader2 size={12} className="animate-spin" /> {t.loading}
        </p>
      ) : (
        <>
          <div>
            <p style={label}>{t.productName}</p>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, fontWeight: 700, color: 'var(--gd-ink)', lineHeight: 1.5, wordBreak: 'break-all' }}>
              {seed.productName || t.none}
            </p>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
              <p style={label}>{t.coverage}</p>
              {tags.length > 0 && (
                <span style={{ fontSize: 11, fontWeight: 800, color: hit === tags.length ? 'var(--gd-ink)' : 'var(--gd-ink-62)' }}>
                  {fmt(t.coverageCount, { hit, total: tags.length })}
                </span>
              )}
            </div>
            <p style={hint}>{t.tagsHint} {t.coverageHint}</p>
            {tags.length === 0 ? (
              <p style={{ ...hint, marginTop: 6 }}>{t.noTags}</p>
            ) : (
              <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {tags.map((tag, i) => {
                  const ok = covered[i];
                  return (
                    <li
                      key={tag}
                      title={ok ? t.inText : t.notInText}
                      style={{
                        position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px', borderRadius: 999,
                        fontSize: 11.5, fontWeight: 700,
                        background: 'var(--gd-paper)',
                        color: ok ? 'var(--gd-ink)' : 'var(--gd-ink-62)',
                        border: ok ? 'var(--gd-line)' : '1px dashed var(--gd-ink)',
                      }}
                    >
                      {ok ? <CheckCircle2 size={11} /> : <CircleDashed size={11} />}
                      {tag}
                      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
                        {ok ? t.inText : t.notInText}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <p style={label}>{t.attributes}</p>
            <dl style={{ margin: '6px 0 0', display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 10px', fontSize: 12 }}>
              {attrs.map(([k, v]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <dt style={{ color: 'var(--gd-ink-62)' }}>{k}</dt>
                  <dd style={{ margin: 0, color: v ? 'var(--gd-ink)' : 'var(--gd-ink-62)', fontWeight: v ? 600 : 400, wordBreak: 'break-all' }}>
                    {v ?? t.none}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
    </div>
    </StudioWindow>
  );
}
