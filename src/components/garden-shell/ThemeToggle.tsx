'use client';
// D1 header day/night switch, approved form (P4.3 #5, 2026-12-14).
// The owner's hand-drawn sun and moon sit outside the pill on either side,
// line only (currentColor). Pill 60x36 with a solid hand-drawn outline and a
// sky window: day = blush with a small cloud, night = ink with four pink
// stars that twinkle (1.4-1.9s, off under reduced motion). Knob is pink by
// day and white by night and slides with a 0.45s bounce. Only the active
// side's icon is coloured; the other is ink at 28%.
// State = data-theme="night" on <html> + localStorage kk-theme, applied
// before paint by the root layout script. First render is always day (#427),
// then synced on mount. Night styling of the screens comes in P4.4.

import { useCallback, useEffect, useState } from 'react';
import strings from './garden-shell.strings.ko.json';
import { START_PATH } from './hand-paths';
import { SUN_HAND_PATHS, SUN_HAND_VIEWBOX, MOON_HAND_PATHS, MOON_HAND_VIEWBOX } from './hand-icons';

const H = strings.header;
const STORAGE_KEY = 'kk-theme';

function HandIcon({ cls, viewBox, paths }: { cls: string; viewBox: string; paths: readonly string[] }) {
  return (
    <svg className={`gd-theme__icon ${cls}`} viewBox={viewBox} width="18" height="18" aria-hidden="true">
      {paths.map((d, i) => <path key={i} d={d} fill="currentColor" />)}
    </svg>
  );
}

const STAR = 'M5 0C5.4 3 7 4.6 10 5 7 5.4 5.4 7 5 10 4.6 7 3 5.4 0 5 3 4.6 4.6 3 5 0z';

export default function ThemeToggle() {
  const [night, setNight] = useState(false);

  useEffect(() => {
    setNight(document.documentElement.getAttribute('data-theme') === 'night');
  }, []);

  const toggle = useCallback(() => {
    setNight((prev) => {
      const next = !prev;
      const el = document.documentElement;
      if (next) el.setAttribute('data-theme', 'night');
      else el.removeAttribute('data-theme');
      try { localStorage.setItem(STORAGE_KEY, next ? 'night' : 'day'); } catch { /* private mode */ }
      return next;
    });
  }, []);

  return (
    <button
      type="button"
      role="switch"
      className={`gd-theme${night ? ' is-night' : ''}`}
      aria-label={night ? H.themeToDay : H.themeToNight}
      aria-checked={night}
      onClick={toggle}
    >
      <HandIcon cls="gd-theme__sun" viewBox={SUN_HAND_VIEWBOX} paths={SUN_HAND_PATHS} />
      <span className="gd-theme__pill" aria-hidden="true">
        <span className="gd-theme__sky">
          <svg className="gd-theme__cloud" viewBox="0 0 24 12" width="18" height="9">
            <path d="M5 11.2h14a3.6 3.6 0 0 0 .2-7.2A5.2 5.2 0 0 0 9.3 3.2 3.9 3.9 0 0 0 5 11.2z" />
          </svg>
          {[0, 1, 2, 3].map((i) => (
            <svg key={i} className={`gd-theme__star gd-theme__star--${i}`} viewBox="0 0 10 10" width="6" height="6">
              <path d={STAR} />
            </svg>
          ))}
        </span>
        <svg className="gd-theme__track" viewBox="0 0 320 88" preserveAspectRatio="none">
          <path d={START_PATH} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="gd-theme__knob" />
      </span>
      <HandIcon cls="gd-theme__moon" viewBox={MOON_HAND_VIEWBOX} paths={MOON_HAND_PATHS} />
    </button>
  );
}
