// src/lib/auth/session.ts
// ============================================================================
// SEC-LOGIN (2026-12-14, #434) — single-password app lock. Shared by the
// middleware (Edge runtime) and /api/auth/login (Node runtime), so it uses
// Web Crypto only (globalThis.crypto.subtle exists in both).
//
// Cookie value: "v1.<expiresAtMs>.<base64url HMAC-SHA256(secret, 'v1.<exp>')>".
// No user data inside; changing APP_SESSION_SECRET logs every device out.
// Env: APP_PASSWORD, APP_SESSION_SECRET (values set in Vercel by the owner,
// never in code or docs).
// ============================================================================

export const SESSION_COOKIE = 'kk_session';
// D-LOGIN-SESSION: 7 days, renewed by the middleware on each page visit.
export const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

export function sessionCookieOptions(maxAge: number = SESSION_MAX_AGE_SEC) {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge };
}

const enc = new TextEncoder();

function b64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

/** Length-independent constant-time string compare. */
export function safeEqual(a: string, b: string): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export interface AuthEnv {
  password: string | undefined;
  secret: string | undefined;
}

export function authEnv(): AuthEnv {
  return { password: process.env.APP_PASSWORD || undefined, secret: process.env.APP_SESSION_SECRET || undefined };
}

/**
 * Lock is off only in local development with no APP_PASSWORD set. In
 * production (incl. Vercel previews) missing env keeps the app locked.
 */
export function lockDisabled(env: AuthEnv = authEnv()): boolean {
  return process.env.NODE_ENV === 'development' && !env.password;
}

export async function createSessionValue(secret: string, now = Date.now()): Promise<string> {
  const payload = `v1.${now + SESSION_MAX_AGE_SEC * 1000}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

export async function verifySessionValue(value: string | undefined, secret: string | undefined, now = Date.now()): Promise<boolean> {
  if (!value || !secret) return false;
  const parts = value.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const exp = Number(parts[1]);
  // An expiry further out than one session length is an older 30-day cookie.
  if (!Number.isFinite(exp) || exp < now || exp > now + SESSION_MAX_AGE_SEC * 1000 + 60_000) return false;
  return safeEqual(parts[2], await hmac(secret, `${parts[0]}.${parts[1]}`));
}

/** Compare a submitted password with APP_PASSWORD via HMAC digests (constant time). */
export async function passwordMatches(input: string, password: string, secret: string): Promise<boolean> {
  return safeEqual(await hmac(secret, `pw:${input}`), await hmac(secret, `pw:${password}`));
}
