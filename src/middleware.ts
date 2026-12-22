// src/middleware.ts
// ============================================================================
// SEC-LOGIN (2026-12-14, #434) — locks the whole app behind one password.
// Production /api/products answered 200 with no login.
//
// Passes without a session cookie:
//   - /login, /api/auth/* (login / logout)
//   - /api/cron/* (each route checks CRON_SECRET itself)
//   - any /api/* request carrying "Authorization: Bearer <CRON_SECRET>": cron
//     routes call /api/naver/orders, /api/crawler/stock-check and
//     /api/competition on the app's own URL with that header
//   - static files (/_next/*, favicon, robots.txt, public files with an
//     extension outside /api)
//   - /api/products/<id>/ingest-firefly (P4.4): the Firefly browser driver
//     posts from firefly.adobe.com, a cross-origin call that carries no app
//     cookie. It passes with "x-ingest-token: <INGEST_TOKEN>" (env set in
//     Vercel by the owner; unset = no pass). Its CORS preflight (OPTIONS)
//     passes too: the route answers it with headers only.
// Everything else: page -> redirect to /login?next=<path>, API -> 401 JSON.
// ============================================================================
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE, authEnv, createSessionValue, lockDisabled, safeEqual, sessionCookieOptions, verifySessionValue } from '@/lib/auth/session';

function isPublic(pathname: string): boolean {
  if (pathname === '/login' || pathname.startsWith('/api/auth/')) return true;
  if (pathname.startsWith('/api/cron/')) return true;
  if (pathname.startsWith('/_next/')) return true;
  if (pathname === '/favicon.ico' || pathname === '/robots.txt' || pathname === '/icon.svg') return true;
  return !pathname.startsWith('/api/') && /\.[a-zA-Z0-9]{2,5}$/.test(pathname);
}

const INGEST_FIREFLY_RE = /^\/api\/products\/[^/]+\/ingest-firefly$/;
const INGEST_TOKEN_HEADER = 'x-ingest-token';

function isIngestPass(req: NextRequest, pathname: string): boolean {
  if (!INGEST_FIREFLY_RE.test(pathname)) return false;
  if (req.method === 'OPTIONS') return true;
  const token = process.env.INGEST_TOKEN;
  if (!token) return false;
  return safeEqual(req.headers.get(INGEST_TOKEN_HEADER) ?? '', token);
}

function hasCronBearer(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`);
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (isPublic(pathname)) return NextResponse.next();

  const env = authEnv();
  if (lockDisabled(env)) return NextResponse.next();

  const isApi = pathname.startsWith('/api/');
  if (isApi && hasCronBearer(req)) return NextResponse.next();
  if (isApi && isIngestPass(req, pathname)) return NextResponse.next();
  if (await verifySessionValue(req.cookies.get(SESSION_COOKIE)?.value, env.secret)) {
    const res = NextResponse.next();
    // Sliding session: a page visit starts the 7 days again. API calls and
    // prefetches do not, so a late answer cannot undo a logout.
    const prefetch = req.headers.has('next-router-prefetch') || req.headers.get('purpose') === 'prefetch';
    if (!isApi && !prefetch && env.secret) res.cookies.set(SESSION_COOKIE, await createSessionValue(env.secret), sessionCookieOptions());
    return res;
  }

  if (isApi) {
    return NextResponse.json({ error: 'Unauthorized', login: '/login' }, { status: 401, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
  }
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
