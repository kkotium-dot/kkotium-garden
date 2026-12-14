'use client';
// src/app/login/LoginScreen.tsx
// SEC-LOGIN (#434) one-password login, P4.5 look (board v4 DAY A + NIGHT).
// Garden gate in the middle with the login window between the open doors,
// pink yarn lettering on top, today's quote under the window.
// Day: pink strip paper, a roughly cut denim patch behind the yarn (13-point
// clip, -2deg, pink stitch), white Mac window titled with the garden door.
// Night: ink paper with twinkling pink stars, gate dimmed (.62), a torn pink
// paper card with an ink tape label instead of the Mac title bar.
// Day/night comes from the server (KST); a saved kk-theme wins after mount.
// The choice is mirrored on <html data-theme> (not stored) so the quote
// follows it. A wrong key shakes the window; the login request is unchanged.

import { FormEvent, useEffect, useState } from 'react';
import { useGardenQuote } from '@/lib/garden/useGardenQuote';
import S from './login.strings.ko.json';

function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/dashboard';
}

const PATCH = [[2, 8], [20, 2], [44, 6], [66, 1], [97, 4], [99, 40], [95, 70], [98, 97], [64, 99], [35, 94], [4, 97], [6, 58], [1, 30]];
const PATCH_CLIP = `polygon(${PATCH.map(([x, y]) => `${x}% ${y}%`).join(', ')})`;
const STITCH = PATCH.map(([x, y]) => `${(50 + (x - 50) * 0.92).toFixed(1)},${(50 + (y - 50) * 0.88).toFixed(1)}`).join(' ');
const TORN = 'polygon(0% 3%, 6% 0%, 13% 2.5%, 21% .5%, 30% 3%, 41% 1%, 52% 3.5%, 63% .5%, 74% 2.5%, 85% 0%, 94% 2%, 100% .5%, 99% 14%, 100% 31%, 98.5% 49%, 100% 66%, 98.8% 83%, 100% 99%, 90% 97.5%, 79% 100%, 67% 98%, 55% 100%, 43% 97.8%, 31% 100%, 19% 98%, 9% 100%, 0% 98%, 1.2% 81%, 0% 63%, 1.4% 45%, 0% 27%, 1% 12%)';
const STAR = 'M5 0C5.4 3 7 4.6 10 5 7 5.4 5.4 7 5 10 4.6 7 3 5.4 0 5 3 4.6 4.6 3 5 0z';
const STARS = [[8, 14, 14], [22, 70, 10], [84, 12, 12], [91, 58, 16], [14, 44, 8], [76, 86, 10]];

const CSS = `
.kk-login { position: fixed; inset: 0; z-index: 9999; overflow-y: auto; font-family: Pretendard, -apple-system, sans-serif; color: var(--gd-ink);
  background: #F98998 image-set(url('/garden/d1/paper_pink_strip.webp') 1x, url('/garden/d1/paper_pink_strip@2x.webp') 2x) center / cover; }
.kk-login.is-night { background: var(--gd-ink) url('/garden/d1/night/night_ink_paper.webp') center / cover; color: var(--gd-ink); }
.kk-login__in { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 28px 16px 36px; box-sizing: border-box; }
.kk-login__yarn { position: relative; width: min(440px, 82vw); margin-bottom: -6px; z-index: 2; }
.kk-login__yarn img { position: relative; display: block; width: 100%; height: auto; }
.kk-login__patch { position: absolute; inset: -12% -7% -10%; transform: rotate(-2deg); }
.kk-login__patch > span { position: absolute; inset: 0; clip-path: ${PATCH_CLIP};
  background: #4a6a92 url('/garden/d1/night_denim_tile.webp') center / 520px auto; }
.kk-login__patch svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.kk-login__patch polygon { fill: none; stroke: var(--gd-pink); stroke-width: 1.6; stroke-dasharray: 6 4; }
.kk-login.is-night .kk-login__patch { display: none; }
.kk-login__stage { position: relative; width: min(600px, 96vw); transform: translateX(-9%); }
.kk-login__gate { display: block; width: 100%; height: auto; transition: filter .4s ease; }
.kk-login.is-night .kk-login__gate { filter: brightness(.62); }
.kk-login__slot { position: absolute; left: 59%; top: 66%; width: min(330px, 86vw); transform: translate(-50%, -50%); z-index: 3; }
.kk-login .gd-win { width: 100%; border: 1px solid var(--gd-ink); }
.kk-login .gd-win__title { font-family: Pretendard, -apple-system, sans-serif; }
.kk-login__body { padding: 20px 22px 20px; display: flex; flex-direction: column; }
.kk-login__line { margin: 0 0 14px; text-align: center; font-family: var(--gd-font-hand); font-size: 22px; line-height: 1.15; color: var(--gd-red); }
.kk-login__label { margin-bottom: 6px; font-family: var(--gd-font-mono); font-size: 11px; letter-spacing: .18em; }
.kk-login__input { width: 100%; box-sizing: border-box; height: 44px; padding: 0 14px; font-size: 15px; border: 1px solid var(--gd-ink); border-radius: 0;
  background: var(--gd-pink-mid); color: var(--gd-ink); outline: none; font-family: inherit; }
.kk-login__input::placeholder { color: rgba(32, 16, 16, .55) !important; font-family: var(--gd-font-serif); font-style: italic; }
.kk-login__input:focus { box-shadow: inset 0 0 0 1px var(--gd-ink); }
.kk-login__err { min-height: 18px; margin: 6px 0 0; font-family: var(--gd-font-serif); font-style: italic; font-size: 13px; color: var(--gd-red); }
.kk-login__btn { margin-top: 8px; width: 100%; height: 44px; border: 1px solid var(--gd-ink); border-radius: 22px; background: var(--gd-red);
  color: #fff; font-family: var(--gd-font-hand); font-size: 22px; cursor: pointer; }
.kk-login__btn:disabled { background: var(--gd-pink); color: var(--gd-ink); cursor: default; }
.kk-login__card { position: relative; }
.kk-login__card::before { content: ''; position: absolute; inset: 0; clip-path: ${TORN};
  background: var(--gd-pink) url('/garden/d1/night/night_pink_card.webp') center / cover; }
.kk-login__card .kk-login__body { position: relative; padding-top: 30px; }
.kk-login__tape { position: absolute; left: 50%; top: -13px; z-index: 2; transform: translateX(-50%) rotate(-3deg); white-space: nowrap;
  padding: 6px 18px; background: var(--gd-ink); color: var(--gd-pink); font-size: 13px; font-weight: 600; letter-spacing: .02em;
  clip-path: polygon(0 8%, 4% 0, 9% 10%, 14% 0, 86% 0, 91% 12%, 96% 0, 100% 9%, 100% 92%, 96% 100%, 91% 88%, 86% 100%, 14% 100%, 9% 90%, 4% 100%, 0 91%); }
.kk-login__card .kk-login__line { color: var(--gd-ink); }
.kk-login__card .kk-login__btn { background: var(--gd-ink); color: var(--gd-pink); }
.kk-login__card .kk-login__btn:disabled { background: rgba(32, 16, 16, .55); color: var(--gd-pink-mid); }
.kk-login__card .kk-login__input { background: var(--gd-pink-mid); }
.kk-login__quote { position: relative; z-index: 2; margin: 18px 0 0; max-width: 520px; text-align: center; font-family: var(--gd-font-serif); font-style: italic;
  font-size: 20px; line-height: 1.35; color: var(--gd-red); }
.kk-login.is-night .kk-login__quote { color: var(--gd-pink); }
.kk-login__star { position: absolute; display: none; animation: kk-login-twinkle 1.6s ease-in-out infinite; }
.kk-login__star path { fill: var(--gd-pink); }
.kk-login.is-night .kk-login__star { display: block; }
.kk-login__star:nth-of-type(2n) { animation-duration: 1.9s; animation-delay: .4s; }
.kk-login__star:nth-of-type(3n) { animation-duration: 1.4s; animation-delay: .8s; }
@keyframes kk-login-twinkle { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .25; transform: scale(.7); } }
.kk-login.is-wrong .kk-login__slot > * { animation: kk-login-shake .42s cubic-bezier(.36,.07,.19,.97) both; }
@keyframes kk-login-shake {
  10%, 90% { transform: translateX(-2px); } 20%, 80% { transform: translateX(4px); }
  30%, 50%, 70% { transform: translateX(-8px); } 40%, 60% { transform: translateX(8px); }
}
@media (max-width: 640px) {
  .kk-login__stage { transform: none; width: 100%; }
  .kk-login__slot { position: relative; left: auto; top: auto; transform: none; margin: -48% auto 0; width: min(330px, 92%); }
}
@media (prefers-reduced-motion: reduce) { .kk-login.is-wrong .kk-login__slot > *, .kk-login__star { animation: none; } }
`;

export default function LoginScreen({ initialNight }: { initialNight: boolean }) {
  const [night, setNight] = useState(initialNight);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('kk-theme'); } catch { /* private mode */ }
    if (saved === 'night' || saved === 'day') setNight(saved === 'night');
  }, []);

  useEffect(() => {
    const el = document.documentElement;
    if (night) el.setAttribute('data-theme', 'night');
    else el.removeAttribute('data-theme');
  }, [night]);

  const quote = useGardenQuote();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        window.location.replace(safeNext());
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error === 'not_configured' ? S.notConfigured : S.wrongKey);
      if (data.error !== 'not_configured') setShake((n) => n + 1);
    } catch {
      setError(S.network);
    }
    setBusy(false);
  }

  const body = (
    <div className="kk-login__body">
      <p className="kk-login__line">{night ? S.nightLine : S.dayLine}</p>
      <label htmlFor="kk-password" className="kk-login__label">{S.keyLabel}</label>
      <input
        id="kk-password"
        className="kk-login__input"
        type="password"
        autoComplete="current-password"
        autoFocus
        placeholder={S.placeholder}
        value={password}
        onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }}
        aria-invalid={!!error}
        aria-describedby="kk-login-err"
      />
      <p id="kk-login-err" className="kk-login__err" role="alert">{error}</p>
      <button type="submit" className="kk-login__btn" disabled={busy || !password}>
        {busy ? S.busy : S.enter}
      </button>
    </div>
  );

  return (
    <div className={`kk-login${night ? ' is-night' : ''}${shake ? ' is-wrong' : ''}`}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {STARS.map(([x, y, s], i) => (
        <svg key={i} className="kk-login__star" viewBox="0 0 10 10" width={s} height={s} style={{ left: `${x}%`, top: `${y}%` }} aria-hidden="true">
          <path d={STAR} />
        </svg>
      ))}
      <div className="kk-login__in">
        <div className="kk-login__yarn">
          <div className="kk-login__patch" aria-hidden="true">
            <span />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <polygon points={STITCH} vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
          <img src="/garden/d1/night/yarn_less_ordinary.webp" alt={S.yarnAlt} width={1218} height={541} />
        </div>
        <div className="kk-login__stage">
          <img className="kk-login__gate" src="/garden/d1/g_gate.webp" alt="" width={520} height={463} />
          <div className="kk-login__slot">
            {night ? (
              <form key={shake} className="kk-login__card" onSubmit={onSubmit} aria-label={S.nightTape}>
                <span className="kk-login__tape">{S.nightTape}</span>
                {body}
              </form>
            ) : (
              <form key={shake} className="gd-win" onSubmit={onSubmit} aria-label={S.windowTitle}>
                <div className="gd-win__bar">
                  <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
                  <span className="gd-win__title">{S.windowTitle}</span>
                </div>
                {body}
              </form>
            )}
          </div>
        </div>
        <p className="kk-login__quote">{quote}</p>
      </div>
    </div>
  );
}
