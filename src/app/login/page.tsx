'use client';
// src/app/login/page.tsx
// SEC-LOGIN (2026-12-14, #434) — one-password login.
// Design: CODE_HANDOFF_2026-12-14_D1_P41.md section 7 — pink canvas, centred
// mac window titled with the garden gate, hand 'welcome back', one password
// field, red enter button, today's quote; a wrong key shakes the window.
// Rendered as a fixed full-screen layer over the root layout so the shell
// (header, footer) stays hidden without touching layout.tsx.

import { FormEvent, useState } from 'react';
import { useGardenQuote } from '@/lib/garden/useGardenQuote';
import S from './login.strings.ko.json';

function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/dashboard';
}

const CSS = `
.kk-login { position: fixed; inset: 0; z-index: 9999; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 22px; padding: 24px; overflow-y: auto; background: var(--gd-pink); font-family: Pretendard, -apple-system, sans-serif; color: var(--gd-ink); }
.kk-login .gd-win { width: 100%; max-width: 400px; }
.kk-login .gd-win__title { font-family: Pretendard, -apple-system, sans-serif; }
.kk-login__body { padding: 26px 28px 28px; display: flex; flex-direction: column; align-items: center; }
.kk-login__hand { margin: 0 0 4px; font-family: var(--gd-font-hand); font-size: 44px; line-height: 1.1; color: var(--gd-red); }
.kk-login__sub { margin: 0 0 22px; font-size: 13px; color: rgba(32,16,16,.62); }
.kk-login__label { align-self: stretch; margin-bottom: 8px; font-size: 13px; font-weight: 600; }
.kk-login__input { width: 100%; height: 46px; padding: 0 14px; font-size: 15px; border: var(--gd-line); border-radius: 0;
  background: var(--gd-blush); color: var(--gd-ink); outline: none; font-family: inherit; }
.kk-login__input:focus { background: var(--gd-paper); box-shadow: inset 0 0 0 1px var(--gd-red); border-color: var(--gd-red); }
.kk-login__err { align-self: stretch; min-height: 20px; margin: 8px 0 0; font-size: 13px; font-weight: 600; color: var(--gd-red); }
.kk-login__btn { margin-top: 10px; width: 100%; height: 48px; border: var(--gd-line); border-radius: 0; background: var(--gd-red);
  color: #fff; font-family: inherit; font-size: 15px; font-weight: 700; cursor: pointer; }
.kk-login__btn:disabled { background: var(--gd-pink-mid); color: var(--gd-ink); cursor: default; }
.kk-login__quote { margin: 0; max-width: 520px; text-align: center; font-family: var(--gd-font-serif); font-style: italic;
  font-size: 22px; line-height: 1.35; color: var(--gd-red); }
.kk-login.is-wrong .gd-win { animation: kk-login-shake .42s cubic-bezier(.36,.07,.19,.97) both; }
@keyframes kk-login-shake {
  10%, 90% { transform: translateX(-2px); } 20%, 80% { transform: translateX(4px); }
  30%, 50%, 70% { transform: translateX(-8px); } 40%, 60% { transform: translateX(8px); }
}
@media (prefers-reduced-motion: reduce) { .kk-login.is-wrong .gd-win { animation: none; } }
`;

export default function LoginPage() {
  const quote = useGardenQuote();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);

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

  return (
    <div className={`kk-login${shake ? ' is-wrong' : ''}`}>
      <style>{CSS}</style>
      <form className="gd-win" key={shake} onSubmit={onSubmit} aria-label={S.windowTitle}>
        <div className="gd-win__bar">
          <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
          <span className="gd-win__title">{S.windowTitle}</span>
        </div>
        <div className="kk-login__body">
          <p className="kk-login__hand">{S.hand}</p>
          <p className="kk-login__sub">{S.sub}</p>
          <label htmlFor="kk-password" className="kk-login__label">{S.passwordLabel}</label>
          <input
            id="kk-password"
            className="kk-login__input"
            type="password"
            autoComplete="current-password"
            autoFocus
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
      </form>
      <p className="kk-login__quote">{quote}</p>
    </div>
  );
}
