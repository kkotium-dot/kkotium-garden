'use client';
// D1 Phase 2 — Kkotti notice (handoff section 2 items 1-2).
// - Icon: red line envelope with a solid red flower on its top-right corner.
// - One red hand-written line that follows the app state (top priority only).
// - Mac banner slides in top-right on a new state, hides after ~6s.
// - Clicking the icon lists recent notices. Read state lives in
//   localStorage only (no server write).

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import strings from './garden-shell.strings.ko.json';
import { countWord, useKkottiStatus, type KkottiLevel } from './useKkottiStatus';

const SEEN_KEY = 'gd-kkotti-seen';
const RECENT_KEY = 'gd-kkotti-recent';
const RECENT_MAX = 10;
const BANNER_MS = 6000;

interface RecentNotice {
  id: string;
  level: KkottiLevel;
  count: number;
  at: number;
}

const L = strings.kkotti;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: notices simply show again next visit */
  }
}

export function handLine(level: KkottiLevel, count: number): string {
  return L.levels[level].hand.replace('{count}', countWord(count));
}

function koLine(level: KkottiLevel, count: number): string {
  return L.levels[level].ko.replace('{count}', count.toLocaleString('ko-KR'));
}

function relTime(at: number): string {
  const min = Math.max(0, Math.round((Date.now() - at) / 60_000));
  if (min < 1) return L.justNow;
  if (min < 60) return L.minutesAgo.replace('{n}', String(min));
  const hr = Math.round(min / 60);
  if (hr < 48) return L.hoursAgo.replace('{n}', String(hr));
  return L.daysAgo.replace('{n}', String(Math.round(hr / 24)));
}

export function KkottiIcon({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <g fill="none" stroke="var(--gd-red)" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        <rect x="3" y="12" width="28" height="20" />
        <path d="M3 12l14 11 14-11" />
        <path d="M3 32l10-9M31 32l-10-9" />
      </g>
      <g fill="var(--gd-red)">
        <circle cx="32" cy="5.2" r="3.2" />
        <circle cx="36.6" cy="8.6" r="3.2" />
        <circle cx="34.9" cy="14" r="3.2" />
        <circle cx="29.1" cy="14" r="3.2" />
        <circle cx="27.4" cy="8.6" r="3.2" />
        <circle cx="32" cy="10" r="3.4" />
      </g>
    </svg>
  );
}

export default function KkottiNotice({ compact = false }: { compact?: boolean }) {
  const status = useKkottiStatus();
  const [banner, setBanner] = useState<RecentNotice | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [recent, setRecent] = useState<RecentNotice[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRecent(readJson<RecentNotice[]>(RECENT_KEY, []));
  }, []);

  // New state -> banner once per id.
  useEffect(() => {
    if (!status.ready || status.level === 'quiet') return;
    const seen = readJson<string[]>(SEEN_KEY, []);
    if (seen.includes(status.id)) return;
    const notice: RecentNotice = { id: status.id, level: status.level, count: status.count, at: Date.now() };
    writeJson(SEEN_KEY, [...seen, status.id].slice(-50));
    const next = [notice, ...readJson<RecentNotice[]>(RECENT_KEY, []).filter((n) => n.id !== notice.id)].slice(0, RECENT_MAX);
    writeJson(RECENT_KEY, next);
    setRecent(next);
    setBanner(notice);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setBanner(null), BANNER_MS);
  }, [status.ready, status.level, status.id, status.count]);

  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  // Close the list on outside click / Escape.
  useEffect(() => {
    if (!listOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setListOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setListOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [listOpen]);

  const closeBanner = useCallback(() => setBanner(null), []);

  return (
    <div ref={wrapRef} className="gd-kk">
      <button
        type="button"
        className="gd-kk__icon"
        aria-label={L.iconAria}
        aria-expanded={listOpen}
        aria-haspopup="dialog"
        onClick={() => setListOpen((v) => !v)}
      >
        <KkottiIcon />
      </button>
      {!compact && (
        <span className="gd-kk__line gd-hw" aria-live="polite">
          {handLine(status.level, status.count)}
        </span>
      )}

      {listOpen && (
        <div className="gd-win gd-kk__list" role="dialog" aria-label={L.listTitle}>
          <div className="gd-win__bar">
            <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
            <span className="gd-win__title">{L.listTitle}</span>
          </div>
          {recent.length === 0 ? (
            <p className="gd-kk__empty">{L.listEmpty}</p>
          ) : (
            <ul className="gd-kk__items">
              {recent.map((n) => (
                <li key={n.id + n.at} className="gd-win__row">
                  <Link href={L.levels[n.level].href} onClick={() => setListOpen(false)}>
                    <b>{koLine(n.level, n.count)}</b>
                    <span className="gd-mono">{relTime(n.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {banner && (
        <div className="gd-win gd-kk__banner" role="status">
          <div className="gd-win__bar">
            <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
            <span className="gd-win__title">{L.bannerFrom}</span>
            <button type="button" className="gd-kk__x" aria-label={L.bannerClose} onClick={closeBanner}>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
            </button>
          </div>
          <div className="gd-kk__body">
            <b>{koLine(banner.level, banner.count)}</b>
            <span className="gd-hw gd-kk__wit">{handLine(banner.level, banner.count)}</span>
            <Link href={L.levels[banner.level].href} className="gd-kk__go" onClick={closeBanner}>{L.go}</Link>
          </div>
        </div>
      )}
    </div>
  );
}
