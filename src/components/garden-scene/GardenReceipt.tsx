// src/components/garden-scene/GardenReceipt.tsx
// D1 P4.7 #3/#4: the receipt grammar shared by Today's Garden (day desk) and
// Tonight's Garden (night close). Layers, outside in: white stamp paper with
// evenly cut holes on all four sides, inner white paper with a 1px ink line,
// pink title strip, four cells between two 1.5px black rules, a pink ledger
// paper with light red lines for the list, then the day's line and a
// signature. Lace sits behind the left edge and a polaroid at the bottom
// right. Colours are the app's four (red, pink, pink-mid, ink) plus white.

import Link from 'next/link';
import type { ReactNode } from 'react';

/** Title with one handwritten red G (the G of GARDEN). */
export function ReceiptTitle({ text }: { text: string }) {
  const up = text.toUpperCase();
  const i = up.lastIndexOf('G');
  return (
    <h3 className="gd-rc__h">
      {i < 0 ? up : up.slice(0, i)}
      {i >= 0 && <span className="gd-rc__g">G</span>}
      {i >= 0 && up.slice(i + 1)}
    </h3>
  );
}

export interface ReceiptCell { label: string; value: string }

export function ReceiptCells({ cells }: { cells: ReceiptCell[] }) {
  return (
    <dl className="gd-rc__cells">
      {cells.map((c) => (
        <div key={c.label} className="gd-rc__cell">
          <dt>{c.label}</dt>
          <dd>{c.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface ReceiptRow {
  key: string;
  label: string;
  /** Right-hand value; null/undefined shows the empty mark. */
  value?: string | number | null;
  href?: string;
  /** Emphasised value (red). */
  hot?: boolean;
  /** Check box before the label (tomorrow list). */
  check?: boolean;
}

export function ReceiptList({ sections, empty }: { sections: { title: string; rows: ReceiptRow[] }[]; empty: string }) {
  return (
    <div className="gd-rc__list">
      {sections.map((sec) => (
        <div key={sec.title} className="gd-rc__sec">
          <p className="gd-rc__sh">{sec.title}</p>
          {sec.rows.map((r) => {
            const inner = (
              <>
                <span className="gd-rc__lb">
                  {r.check && <i className="gd-rc__box" aria-hidden="true" />}
                  {r.label}
                </span>
                {r.value !== undefined && (
                  <span className={`gd-rc__v${r.hot ? ' is-hot' : ''}`}>
                    {typeof r.value === 'number' ? r.value.toLocaleString('ko-KR') : r.value ?? empty}
                  </span>
                )}
              </>
            );
            return r.href ? (
              <Link key={r.key} href={r.href} className="gd-rc__row">{inner}</Link>
            ) : (
              <div key={r.key} className="gd-rc__row">{inner}</div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function ReceiptFoot({ line, sign }: { line: string; sign: string }) {
  return (
    <div className="gd-rc__foot">
      <p className="gd-rc__line">{line}</p>
      <p className="gd-rc__sign gd-hw">{sign}</p>
    </div>
  );
}

/** Polaroid: a small white print with the symbol (or the moon) and a silver star. */
export function ReceiptPolaroid({ art }: { art: 'kkotti' | 'moon' }) {
  return (
    <span className={`gd-rc__pola is-${art}`} aria-hidden="true">
      <span className="gd-rc__shot">
        <img className="gd-rc__art" src={art === 'moon' ? '/garden/d1/sky/sky_moon.webp' : '/garden/d1/symbol-color.svg'} alt="" draggable={false} />
        <img className="gd-rc__star" src="/garden/d1/sky/star_a.webp" alt="" draggable={false} />
      </span>
    </span>
  );
}

/** Wrapper: stamp paper + inner paper; lace and polaroid are siblings so the perforation mask never clips them. */
export function ReceiptShell({ tone, children, art, lace = true }: { tone: 'day' | 'night'; children: ReactNode; art: 'kkotti' | 'moon'; lace?: boolean }) {
  return (
    <div className={`gd-rcw is-${tone}`}>
      {lace && <img className="gd-rcw__lace" src="/garden/d1/g_lace.webp" alt="" draggable={false} />}
      <div className="gd-rc">
        <div className="gd-rc__in">{children}</div>
      </div>
      <ReceiptPolaroid art={art} />
    </div>
  );
}
