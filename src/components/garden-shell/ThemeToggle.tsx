'use client';
// D1 header day/night switch (P4.1 #6, decided 2026-12-14): dashed hand-drawn
// pill + white knob that slides with a small bounce (0.45s), Mac-switch style.
// Day = light track, knob left with a red sun; night = ink track, knob right
// with a pink moon (icon set 2, line drawings). State = data-theme="night" on
// <html> + localStorage kk-theme, applied before paint by the root layout
// script. First render is always day (#427), then synced on mount. Night
// colours and the night garden wait for the concept board.

import { useCallback, useEffect, useState } from 'react';
import strings from './garden-shell.strings.ko.json';
import { START_PATH } from './hand-paths';

const H = strings.header;
const STORAGE_KEY = 'kk-theme';

function Sun() {
  return (
    <svg className="gd-theme__sun" viewBox="0 0 28 28" width="16" height="16" aria-hidden="true">
      <g fill="none" stroke="var(--gd-red)" strokeWidth="2" strokeLinecap="round">
        <circle cx="14" cy="14" r="5.2" />
        <path d="M14 2.8v3M14 22.2v3M2.8 14h3M22.2 14h3M6.1 6.1l2.1 2.1M19.8 19.8l2.1 2.1M6.1 21.9l2.1-2.1M19.8 8.2l2.1-2.1" />
      </g>
    </svg>
  );
}

function Moon() {
  return (
    <svg className="gd-theme__moon" viewBox="0 0 28 28" width="16" height="16" aria-hidden="true">
      <g fill="none" stroke="var(--gd-pink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18.6 4.4A9.6 9.6 0 1 0 23.6 19 7.6 7.6 0 0 1 18.6 4.4z" />
      </g>
    </svg>
  );
}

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
      <svg className="gd-theme__track" viewBox="0 0 320 88" preserveAspectRatio="none" aria-hidden="true">
        <path d={START_PATH} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="gd-theme__knob" aria-hidden="true">
        <Sun />
        <Moon />
      </span>
    </button>
  );
}
