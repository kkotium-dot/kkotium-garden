'use client';
// D1 header day/night button (approved 2026-12-14, plan A): the sun or moon
// sits inside the one-stroke hand loop of the start button. Clicking swaps
// them (sun sets downward, moon rises, 0.4s). State = data-theme="night" on
// <html> + localStorage kk-theme; the pre-paint script in the root layout
// applies a saved night before first paint. First render is always day
// (#427), then synced on mount. Night colours wait for the concept board.

import { useCallback, useEffect, useState } from 'react';
import strings from './garden-shell.strings.ko.json';
import { START_PATH } from './hand-paths';

const H = strings.header;
const STORAGE_KEY = 'kk-theme';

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
      className={`gd-theme${night ? ' is-night' : ''}`}
      aria-label={night ? H.themeToDay : H.themeToNight}
      aria-pressed={night}
      onClick={toggle}
    >
      <svg className="gd-theme__ring" viewBox="0 0 320 88" preserveAspectRatio="none" aria-hidden="true">
        <path d={START_PATH} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="gd-theme__sky" aria-hidden="true">
        <img className="gd-theme__sun" src="/garden/d1/icon-sun.svg" alt="" width={22} height={22} />
        <img className="gd-theme__moon" src="/garden/d1/icon-moon.svg" alt="" width={22} height={22} />
      </span>
    </button>
  );
}
