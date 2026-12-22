// src/app/api/auth/login/route.ts
// SEC-LOGIN (2026-12-14, #434) — POST { password } -> signed session cookie
// (httpOnly, secure in production, SameSite=Lax, 7 days). A wrong password
// waits ~800 ms; 5 wrong ones pause that address for 15 minutes.
// { test: true } only checks the password: same limit, no cookie.
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, authEnv, createSessionValue, passwordMatches, sessionCookieOptions } from '@/lib/auth/session';
import { clearAttempts, takeAttempt, throttleKey } from '@/lib/auth/throttle';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { password, secret } = authEnv();
  if (!password || !secret) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as { password?: unknown; test?: unknown };
  const input = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  // Counted before the check, so parallel guesses cannot pass the limit.
  const key = await throttleKey(req.headers, secret);
  const attempt = await takeAttempt(key);
  if (!attempt.allowed) return locked(attempt.retryAfterSec);
  if (!input || !(await passwordMatches(input, password, secret))) {
    await new Promise((r) => setTimeout(r, 800));
    if (attempt.last) return locked(attempt.retryAfterSec);
    return NextResponse.json({ ok: false, error: 'wrong_password' }, { status: 401 });
  }
  await clearAttempts(key);
  if (body.test === true) return NextResponse.json({ ok: true, test: true });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionValue(secret), sessionCookieOptions());
  return res;
}

function locked(retryAfterSec: number) {
  return NextResponse.json({ ok: false, error: 'locked' }, { status: 429, headers: { 'Retry-After': String(retryAfterSec) } });
}
