'use client';
// D1 header day/night switch, board v4 "pill switch" (P4.4 #1, 2026-12-14).
// Smooth 68x38 capsule (ink 1.6px). Day: white pill, pink knob left, red
// hand sun in the empty slot on the right. Night: ink pill, white knob right,
// pink hand moon on the left plus four twinkling pink stars. A press bounces
// the knob (0.5s), pops four sparkles (red into day, pink into night), spins
// the sun out and the moon in. Reduced motion switches at once.
// State = data-theme="night" on <html> + localStorage kk-theme, applied
// before paint by the root layout script. First render is always day (#427),
// then synced on mount.

import { useCallback, useEffect, useState } from 'react';
import strings from './garden-shell.strings.ko.json';
import { SUN_HAND_PATHS, SUN_HAND_VIEWBOX, MOON_HAND_PATHS, MOON_HAND_VIEWBOX } from './hand-icons';

const H = strings.header;
const STORAGE_KEY = 'kk-theme';
const STAR = 'M5 0C5.4 3 7 4.6 10 5 7 5.4 5.4 7 5 10 4.6 7 3 5.4 0 5 3 4.6 4.6 3 5 0z';

function HandIcon({ cls, viewBox, paths }: { cls: string; viewBox: string; paths: readonly string[] }) {
  return (
    <svg className={`gd-theme__icon ${cls}`} viewBox={viewBox} width="16" height="16" aria-hidden="true">
      {paths.map((d, i) => <path key={i} d={d} fill="currentColor" />)}
    </svg>
  );
}

export default function ThemeToggle() {
  const [night, setNight] = useState(false);
  const [burst, setBurst] = useState(0);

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
    setBurst((n) => n + 1);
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
      <span className="gd-theme__pill" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <svg key={i} className={`gd-theme__star gd-theme__star--${i}`} viewBox="0 0 10 10">
            <path d={STAR} />
          </svg>
        ))}
        <HandIcon cls="gd-theme__moon" viewBox={MOON_HAND_VIEWBOX} paths={MOON_HAND_PATHS} />
        <HandIcon cls="gd-theme__sun" viewBox={SUN_HAND_VIEWBOX} paths={SUN_HAND_PATHS} />
        <span className="gd-theme__knob">
          {burst > 0 && (
            <span key={burst} className="gd-theme__burst">
              {[0, 1, 2, 3].map((i) => (
                <svg key={i} className={`gd-theme__spark gd-theme__spark--${i}`} viewBox="0 0 10 10">
                  <path d={STAR} />
                </svg>
              ))}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
