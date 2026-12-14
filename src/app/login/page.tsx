'use client';
// src/app/login/page.tsx
// SEC-LOGIN (2026-12-14, #434) — one-password login. Rendered as a fixed
// full-screen sheet over the root layout so the shell (header, footer) stays
// hidden without touching layout.tsx. D1 tokens (--gd-*) only.

import { FormEvent, useState } from 'react';

function safeNext(): string {
  if (typeof window === 'undefined') return '/dashboard';
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/dashboard';
}

export default function LoginPage() {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
      setError(data.error === 'not_configured' ? '로그인 설정이 아직 없습니다. 관리자에게 문의하세요.' : '비밀번호가 맞지 않습니다.');
    } catch {
      setError('연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    }
    setBusy(false);
  }

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--gd-pink-mid, #FFC2E3)', padding: 24, overflowY: 'auto',
      }}
    >
      <form
        onSubmit={onSubmit}
        className="gd-sheet"
        style={{ width: '100%', maxWidth: 380, background: 'var(--gd-paper, #fff)', border: 'var(--gd-line, 1px solid #201010)' }}
      >
        <div style={{ background: 'var(--gd-red, #E62310)', padding: '28px 24px 22px', textAlign: 'center', borderBottom: 'var(--gd-line, 1px solid #201010)' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/kkotium-symbol-white.svg" alt="" width={56} height={56} style={{ margin: '0 auto 10px', display: 'block' }} />
          <p style={{ margin: 0, fontFamily: 'var(--gd-font-hand)', fontSize: 34, lineHeight: 1, color: '#fff' }}>Welcome!</p>
          <p style={{ margin: '8px 0 0', fontFamily: 'var(--gd-font-mono)', fontSize: 12, letterSpacing: '0.12em', color: '#fff' }}>KKOTIUM GARDEN</p>
        </div>
        <div style={{ padding: 24 }}>
          <label htmlFor="kk-password" style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--gd-ink, #201010)', marginBottom: 8 }}>
            비밀번호
          </label>
          <input
            id="kk-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{
              width: '100%', height: 44, padding: '0 12px', fontSize: 15, borderRadius: 0,
              border: 'var(--gd-line, 1px solid #201010)', background: 'var(--gd-blush, #FFF3F9)', color: 'var(--gd-ink, #201010)', outline: 'none',
            }}
          />
          {error && (
            <p role="alert" style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--gd-red, #E62310)' }}>{error}</p>
          )}
          <button
            type="submit"
            disabled={busy || !password}
            style={{
              marginTop: 16, width: '100%', height: 46, borderRadius: 0, border: 'var(--gd-line, 1px solid #201010)',
              background: busy || !password ? 'var(--gd-pink-mid, #FFC2E3)' : 'var(--gd-red, #E62310)',
              color: busy || !password ? 'var(--gd-ink, #201010)' : '#fff',
              fontFamily: 'var(--gd-font-mono)', fontSize: 14, fontWeight: 600, letterSpacing: '0.08em',
              cursor: busy || !password ? 'default' : 'pointer',
            }}
          >
            {busy ? '확인 중...' : '정원 들어가기'}
          </button>
        </div>
      </form>
    </div>
  );
}
