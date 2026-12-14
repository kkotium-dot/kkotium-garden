// src/app/api/auth/login/route.ts
// SEC-LOGIN (2026-12-14, #434) — POST { password } -> signed session cookie
// (httpOnly, secure in production, SameSite=Lax, 30 days). A wrong password
// waits ~800 ms before answering to slow guessing.
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, SESSION_MAX_AGE_SEC, authEnv, createSessionValue, passwordMatches } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { password, secret } = authEnv();
  if (!password || !secret) {
    return NextResponse.json({ ok: false, error: 'not_configured' }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  const input = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  if (!input || !(await passwordMatches(input, password, secret))) {
    await new Promise((r) => setTimeout(r, 800));
    return NextResponse.json({ ok: false, error: 'wrong_password' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionValue(secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SEC,
  });
  return res;
}
