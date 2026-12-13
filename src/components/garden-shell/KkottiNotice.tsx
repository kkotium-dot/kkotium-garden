'use client';
// D1 Phase 2 — Kkotti notice (handoff section 2 items 1-2).
// - Icon: red line envelope with a solid red flower on its top-right corner.
// - One red hand-written line that follows the app state (top priority only).
// - Mac banner slides in top-right on a new state, hides after ~6s.
// - Clicking the icon lists recent Kkotti notices (read state in
//   localStorage only) and the app notifications that used to sit behind the
//   bell (NotificationCenter, same /api/notifications endpoints: poll every
//   30s, click = mark read, mark all read).

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import strings from './garden-shell.strings.ko.json';
import { countWord, useKkottiStatus, type KkottiLevel } from './useKkottiStatus';

const SEEN_KEY = 'gd-kkotti-seen';
const RECENT_KEY = 'gd-kkotti-recent';
const RECENT_MAX = 10;
const BANNER_MS = 6000;

interface ServerNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  time: string;
  read: boolean;
}

interface RecentNotice {
  id: string;
  level: KkottiLevel;
  count: number;
  at: number;
}

const L = strings.kkotti;
const N = strings.kkotti.notices;
const POLL_MS = 30_000;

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
  const [server, setServer] = useState<ServerNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRecent(readJson<RecentNotice[]>(RECENT_KEY, []));
  }, []);

  // App notifications (moved from NotificationCenter, same behaviour).
  const fetchServer = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications');
      if (!res.ok) return;
      const data = await res.json();
      setServer(data.notifications || []);
      setUnread(data.unreadCount || 0);
    } catch {
      /* keep the last list; the next poll retries */
    }
  }, []);

  useEffect(() => {
    fetchServer();
    const id = setInterval(fetchServer, POLL_MS);
    return () => clearInterval(id);
  }, [fetchServer]);

  const markRead = async (id: string) => {
    try {
      const res = await fetch(`/api/notifications/${id}/read`, { method: 'POST' });
      if (!res.ok) return;
      setServer((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnread((prev) => Math.max(0, prev - 1));
    } catch {
      /* ignore: stays unread */
    }
  };

  const markAll = async () => {
    try {
      const res = await fetch('/api/notifications/read-all', { method: 'POST' });
      if (!res.ok) return;
      setServer((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(0);
    } catch {
      /* ignore: stays unread */
    }
  };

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
        aria-label={unread > 0 ? `${L.iconAria} · ${N.unread.replace('{n}', String(unread))}` : L.iconAria}
        aria-expanded={listOpen}
        aria-haspopup="dialog"
        onClick={() => setListOpen((v) => !v)}
      >
        <KkottiIcon />
        {unread > 0 && <span className="gd-kk__dot" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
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
          <div className="gd-kk__sec">
            <span className="gd-eyebrow">{N.server}</span>
            <span className="gd-kk__meta">{unread > 0 ? N.unread.replace('{n}', String(unread)) : N.allRead}</span>
            {unread > 0 && <button type="button" className="gd-kk__all" onClick={markAll}>{N.markAll}</button>}
          </div>
          {server.length === 0 ? (
            <p className="gd-kk__empty">{N.serverEmpty}</p>
          ) : (
            <ul className="gd-kk__items">
              {server.map((n) => (
                <li key={n.id} className={`gd-win__row${n.read ? '' : ' is-unread'}`}>
                  <button type="button" className="gd-kk__srv" onClick={() => { if (!n.read) markRead(n.id); }}>
                    <b>{n.title}</b>
                    <span>{n.message}</span>
                    <span className="gd-mono">{n.time}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="gd-kk__sec">
            <span className="gd-eyebrow">{N.kkotti}</span>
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
