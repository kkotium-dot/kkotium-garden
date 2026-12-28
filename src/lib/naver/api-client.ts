// src/lib/naver/api-client.ts
// Naver SmartStore Channel API client
// Docs: https://api.commerce.naver.com/docs
// Auth: OAuth 2.0 Client Credentials (client_id + client_secret -> access_token)
//
// Architecture (2026-05-06, A3-4-DIAG follow-up):
//   When NAVER_PROXY_URL is set: ALL traffic (including token) goes through proxy.
//     The proxy runs on a registered IP (home computer via Tailscale Funnel, or
//     Naver Cloud VM in the future) and handles token + API calls.
//   When NAVER_PROXY_URL is empty: direct OAuth + API call from current process.
//     Used in local dev where the registered home IP is the originating IP.
//
// Required env vars (PROXY mode):
//   NAVER_PROXY_URL  -- e.g. https://your-mac.tailnet.ts.net (Tailscale Funnel)
//   PROXY_SECRET     -- shared secret matching home-proxy
// Required env vars (direct mode, local dev):
//   NAVER_CLIENT_ID
//   NAVER_CLIENT_SECRET (bcrypt salt format $2a$04$...; in .env.local must escape $ as \$)

import bcrypt from 'bcryptjs';

const BASE_URL = 'https://api.commerce.naver.com/external';
const AUTH_URL = 'https://api.commerce.naver.com/external/v1/oauth2/token';

// Read env at runtime (not module load) so dev/prod behavior matches
function getProxyConfig() {
  return {
    url:    process.env.NAVER_PROXY_URL ?? '',
    secret: process.env.PROXY_SECRET ?? process.env.CRON_SECRET ?? '',
  };
}

// ── Diagnostic classifier (P0 fetch-failed root-cause) ────────────────────
// RESEARCH §4 분기: GW.IP_NOT_ALLOWED / ECONNRESET / ETIMEDOUT / 429 / 약관차단
export type NaverFailKind =
  | 'IP_NOT_ALLOWED'      // HTTP 403 + GW.IP_NOT_ALLOWED — Vercel 유동 IP 차단 (Static IP 또는 프록시 필요)
  | 'RATE_LIMIT'          // HTTP 429 — 1~2초 backoff 후 재호출
  | 'NETWORK_RESET'       // ECONNRESET / UND_ERR_SOCKET — keep-alive 닫힌 소켓 재사용
  | 'NETWORK_TIMEOUT'     // ETIMEDOUT
  | 'DNS_FAIL'            // EAI_AGAIN / ENOTFOUND
  | 'HTTP_ERROR'          // 4xx/5xx (분류 불명)
  | 'AUTH_FAIL'           // 토큰 발급 실패 (분류 불명)
  | 'AUTH_SIGN_INVALID'   // NAVER 분류 GAP (#62): client_secret_sign not-valid.args — 시크릿 서명 불일치 (운영자 NAVER_CLIENT_SECRET 교체 필요)
  | 'APP_STATUS_INVALID'  // NAVER-APP-1: 커머스 API 애플리케이션 상태 무효 (운영자 콘솔 조치 필요)
  | 'UNKNOWN';

// ── NAVER-APP-1 (#62/#160): application-status-invalid common signal ─────────
// Naver Commerce OAuth rejects the token request when the registered application
// status is invalid (expired / unapproved / contract-renewal / deactivated). It
// is NOT a credential or code fault — it needs an operator action in the Commerce
// API center, and it surfaces identically on EVERY path (token + API, proxy +
// direct). We detect it once (here) so all callers can surface one honest message
// instead of an opaque, repeating 500. Matches the gateway type token and the
// Korean message the API returns.
const APP_STATUS_INVALID_RE =
  /eapp-application\.status\.invalid|어플리케이션 상태가 유효하지 않습니다/i;

export const NAVER_APP_STATUS_USER_MESSAGE =
  '네이버 커머스 API 애플리케이션 상태가 유효하지 않습니다. 네이버 커머스 API 센터에서 애플리케이션 상태(승인·약관 동의·계약 갱신)를 확인해 주세요.';

// ── NAVER 분류 GAP (#62): client_secret_sign not-valid.args ──────────────────
// The OAuth token request signs `${clientId}_${timestamp}` with the client
// secret (bcrypt). When the configured NAVER_CLIENT_SECRET is wrong/stale, Naver
// rejects the request with an invalidInputs entry naming `client_secret_sign`
// and type `not-valid.args`. This is NOT a transient outage — it needs the
// operator to replace the secret (proxy/server env). Previously it fell through
// to a generic AUTH_FAIL/HTTP_ERROR, so the dashboard could read it as a vague
// "unavailable" (or, on a 200-wrapped proxy body, a false "ok"). Detect it
// explicitly so every caller surfaces an honest, actionable message.
const CLIENT_SECRET_SIGN_INVALID_RE = /not-valid\.args/i;

export const NAVER_CLIENT_SECRET_USER_MESSAGE =
  '네이버 커머스 API 시크릿 서명(client_secret_sign)이 유효하지 않습니다. 프록시/서버 환경변수의 NAVER_CLIENT_SECRET 값을 최신 시크릿으로 교체($ 이스케이프)하고 재시작해 주세요.';

/**
 * True when an error is the client_secret_sign not-valid.args signature failure
 * (#62). Mirrors isNaverAppStatusInvalid: checks the structured diagnostic kind
 * and the captured body, then the raw message as a fallback.
 */
export function isNaverClientSecretInvalid(error: unknown): boolean {
  if (error instanceof NaverApiError) {
    if (error.diagnostic?.kind === 'AUTH_SIGN_INVALID') return true;
    if (error.diagnostic?.bodyHead && isClientSecretSignBody(error.diagnostic.bodyHead)) return true;
  }
  return error instanceof Error ? CLIENT_SECRET_SIGN_INVALID_RE.test(error.message) : false;
}

// The not-valid.args type is generic to invalidInputs; require the offending
// field to be client_secret_sign so a different field's not-valid.args (e.g. a
// product attribute) is never misattributed to the secret.
function isClientSecretSignBody(body: string): boolean {
  return CLIENT_SECRET_SIGN_INVALID_RE.test(body) && /client_secret_sign/i.test(body);
}

interface NaverDiagnostic {
  kind: NaverFailKind;
  status?: number;
  errCode?: string;          // undici cause.code (ECONNRESET 등)
  errno?: string;            // numeric/string errno
  syscall?: string;          // 'read' / 'write' — write에서 RST면 keep-alive 재사용 사고
  address?: string;          // remote IP (proxy)
  port?: number;             // remote port
  gwTraceId?: string;        // GNCP-GW-Trace-ID
  rateLimitReplenishRate?: string;
  rateLimitBurstCapacity?: string;
  bodyHead?: string;         // first 300 chars
  durationMs?: number;
  method?: string;
  path?: string;
  attempts?: number;         // 자동 재시도 횟수 (1 = 첫 시도 실패)
}

function classifyFetchFailure(
  cause: unknown,
): { kind: NaverFailKind; errCode?: string; errno?: string; syscall?: string; address?: string; port?: number } {
  const c = cause as {
    code?: string; errno?: string | number; syscall?: string;
    address?: string; port?: number; message?: string;
  } | null | undefined;
  const code  = c?.code ?? (typeof c?.errno === 'string' ? c.errno : undefined);
  const errno = typeof c?.errno === 'number' ? String(c.errno) : (typeof c?.errno === 'string' ? c.errno : undefined);
  const syscall = c?.syscall;
  const address = c?.address;
  const port    = c?.port;
  const base = { errCode: code, errno, syscall, address, port };
  if (!code) return { kind: 'UNKNOWN', ...base };
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') return { kind: 'NETWORK_RESET', ...base };
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return { kind: 'NETWORK_TIMEOUT', ...base };
  if (code === 'EAI_AGAIN' || code === 'ENOTFOUND') return { kind: 'DNS_FAIL', ...base };
  return { kind: 'UNKNOWN', ...base };
}

function classifyHttpStatus(status: number, bodyHead: string): NaverFailKind {
  // NAVER-APP-1: detected on the body regardless of the (proxy-rewrapped) status —
  // checked first so it is never masked as a generic HTTP_ERROR.
  if (APP_STATUS_INVALID_RE.test(bodyHead)) return 'APP_STATUS_INVALID';
  // NAVER 분류 GAP (#62): client_secret_sign not-valid.args — body-based, status-
  // agnostic (also catches a proxy 200-wrapped error body), before HTTP_ERROR.
  if (isClientSecretSignBody(bodyHead)) return 'AUTH_SIGN_INVALID';
  // D-IP-2 (2026-12-09): body-based like the two checks above. Through the home
  // proxy the token failure arrives re-wrapped as HTTP 500 with the Naver 403
  // body inside, so the old `status === 403` gate mis-classified a changed home
  // IP as a generic NAVER_ERROR and the dashboard never said "register this IP".
  if (/GW\.IP_NOT_ALLOWED/i.test(bodyHead)) return 'IP_NOT_ALLOWED';
  if (status === 429) return 'RATE_LIMIT';
  if (status >= 400) return 'HTTP_ERROR';
  return 'UNKNOWN';
}

function logNaverDiagnostic(diag: NaverDiagnostic): void {
  // Single-line structured log — easy to grep in Vercel runtime logs.
  console.error(
    `[NAVER_DIAG] kind=${diag.kind}` +
    (diag.status !== undefined ? ` status=${diag.status}` : '') +
    (diag.errCode ? ` errCode=${diag.errCode}` : '') +
    (diag.errno ? ` errno=${diag.errno}` : '') +
    (diag.syscall ? ` syscall=${diag.syscall}` : '') +
    (diag.address ? ` addr=${diag.address}${diag.port ? ':'+diag.port : ''}` : '') +
    (diag.attempts !== undefined ? ` attempts=${diag.attempts}` : '') +
    (diag.gwTraceId ? ` traceId=${diag.gwTraceId}` : '') +
    (diag.rateLimitReplenishRate ? ` rateLimit=${diag.rateLimitReplenishRate}/${diag.rateLimitBurstCapacity ?? '?'}` : '') +
    (diag.durationMs !== undefined ? ` ms=${diag.durationMs}` : '') +
    (diag.method ? ` ${diag.method}` : '') +
    (diag.path ? ` ${diag.path}` : '') +
    (diag.bodyHead ? ` body=${JSON.stringify(diag.bodyHead.slice(0, 300))}` : '')
  );
}

// ── 2026-06-02 P0 — keep-alive 닫힌 소켓 재사용 회선 수정 ──────────────────
// Desktop register 2회 시도 모두 ECONNRESET (durationMs 66/67ms, 거의 동일 =
// 재현 패턴). 같은 Tailscale proxy에서 GET addressbooks는 정상이지만 POST
// /v2/products만 끊김 → idle keep-alive socket 재사용 후 write 즉시 RST 받는
// 전형 패턴 (RESEARCH §4).
//
// 처방:
//   (1) Connection: close 헤더 + keepalive:false — 매 요청 새 연결 (proxy idle
//       timeout 회피).
//   (2) ECONNRESET / UND_ERR_SOCKET 감지 시 백오프 자동 재시도 (200/400/600ms,
//       최대 3회). 다른 종류 에러는 즉시 throw (무한 루프 방지).
//   (3) 매 시도마다 attempt 횟수를 [NAVER_DIAG] 로그에 기록.
const FETCH_MAX_ATTEMPTS = 3;

async function fetchNoKeepAlive(
  url: string,
  init: RequestInit,
  label: string,
): Promise<{ res: Response; attempts: number }> {
  // Force Connection: close — proxy/origin이 응답 후 즉시 FIN하도록.
  const headers = new Headers(init.headers ?? {});
  if (!headers.has('Connection')) headers.set('Connection', 'close');
  // no-store: Next.js 14.2 otherwise keeps these requests (POST too) in its data
  // cache when called from a GET route handler, and the daily cron reads an old
  // store list forever (CRON-FIX 2026-12-28).
  const safeInit: RequestInit = { ...init, headers, keepalive: false, cache: 'no-store' };

  let lastErr: unknown;
  for (let attempt = 1; attempt <= FETCH_MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, safeInit);
      if (attempt > 1) {
        // Surface that the retry actually rescued the request.
        console.warn(`[NAVER_DIAG] retry-success attempt=${attempt} ${label}`);
      }
      return { res, attempts: attempt };
    } catch (e: unknown) {
      lastErr = e;
      const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
      // 재시도 대상: keep-alive 닫힌 소켓 재사용 (ECONNRESET / UND_ERR_SOCKET) 만.
      // 그 외(타임아웃/DNS/인증)는 즉시 throw — 재시도해도 같은 결과.
      const retriable = cls.kind === 'NETWORK_RESET';
      if (!retriable || attempt >= FETCH_MAX_ATTEMPTS) {
        // Attach attempt count onto cause for downstream logging.
        (e as { _naverAttempts?: number })._naverAttempts = attempt;
        throw e;
      }
      const backoff = 200 * attempt;   // 200ms, 400ms (3차 시도 직전)
      console.warn(
        `[NAVER_DIAG] retry-backoff attempt=${attempt}/${FETCH_MAX_ATTEMPTS} ` +
        `errCode=${cls.errCode ?? '?'} syscall=${cls.syscall ?? '?'} ${label} backoff=${backoff}ms`,
      );
      await new Promise(r => setTimeout(r, backoff));
    }
  }
  // Defensive — shouldn't reach here.
  throw lastErr ?? new Error('fetchNoKeepAlive: exhausted without throw');
}

function extractAttempts(e: unknown): number | undefined {
  const n = (e as { _naverAttempts?: number } | null | undefined)?._naverAttempts;
  return typeof n === 'number' ? n : undefined;
}

/**
 * Structured Naver API error. Throwers attach `.diagnostic` so route handlers
 * can return a precise 4xx without re-parsing the message.
 */
export class NaverApiError extends Error {
  diagnostic: NaverDiagnostic;
  constructor(message: string, diagnostic: NaverDiagnostic) {
    super(message);
    this.name = 'NaverApiError';
    this.diagnostic = diagnostic;
  }
}

/**
 * NAVER-APP-1 (#62/#160): true when a caught error is the Naver application-status
 * -invalid failure. Common across every Naver path — any route can call this to
 * surface NAVER_APP_STATUS_USER_MESSAGE honestly instead of a raw repeating 500.
 * Checks the structured diagnostic first, then falls back to scanning the message
 * (covers errors re-thrown without a NaverApiError wrapper).
 */
export function isNaverAppStatusInvalid(error: unknown): boolean {
  if (error instanceof NaverApiError) {
    if (error.diagnostic?.kind === 'APP_STATUS_INVALID') return true;
    if (error.diagnostic?.bodyHead && APP_STATUS_INVALID_RE.test(error.diagnostic.bodyHead)) return true;
  }
  return error instanceof Error ? APP_STATUS_INVALID_RE.test(error.message) : false;
}

// ── 2RPS 글로벌 스로틀 (§4-B) ────────────────────────────────────────────
// 권위=NAVER_STORE_OPERATIONS_UPDATE_2026-07-09 §1: "내스토어 전 API 2RPS 고정".
// 429 반응형 백오프는 이미 있으나(fetchNoKeepAlive의 재시도 + Naver 응답의
// GNCP-GW-RateLimit-Remaining 헤더), 벌크 처리(주문 sync·일괄 재고 갱신 등)에서
// 순간 폭주로 429가 대량 발생하면 각 요청이 backoff 리트라이를 반복해 총 시간이
// 오히려 늘어남. 여기서는 프로세스 전역 큐로 요청 간 최소 간격을 강제(2RPS = 500ms).
// - 토큰 발급 요청도 동일 큐에 태워 인증 폭주까지 완충.
// - 진짜 병렬성이 필요한 (개발 로컬) 케이스에서도 안전 — 서로 다른 요청이
//   동시에 도착해도 순차 대기.
const NAVER_MIN_REQUEST_GAP_MS = 500;
let _naverThrottleTail: Promise<void> = Promise.resolve();

/** 다음 Naver 요청까지 최소 간격 확보. 큐 방식으로 동시성도 자연 순차화. */
export function throttleNaverRequest(): Promise<void> {
  const previous = _naverThrottleTail;
  let release: () => void;
  const gate = new Promise<void>(res => { release = res; });
  _naverThrottleTail = gate;
  return previous.then(async () => {
    await new Promise(r => setTimeout(r, NAVER_MIN_REQUEST_GAP_MS));
    release();
  });
}

// ── Token cache (in-memory, refreshed when expired) ──────────────────────
let _cachedToken: string | null = null;
let _tokenExpiry = 0;

async function getAccessToken(): Promise<string> {
  // Return cached token if still valid (with 60s buffer)
  if (_cachedToken && Date.now() < _tokenExpiry - 60_000) {
    return _cachedToken;
  }

  const proxy = getProxyConfig();

  // [Mode 1] Proxy mode: route token request through proxy (which has registered IP)
  if (proxy.url) {
    const t0 = Date.now();
    let res: Response;
    let attempts = 1;
    try {
      const r = await fetchNoKeepAlive(proxy.url, {
        method: 'POST',
        headers: {
          'Content-Type':   'application/json',
          'x-proxy-secret': proxy.secret,
        },
        body: JSON.stringify({ action: 'token' }),
      }, 'POST [proxy]/token');
      res = r.res;
      attempts = r.attempts;
    } catch (e: unknown) {
      const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
      const diag: NaverDiagnostic = {
        kind: cls.kind === 'UNKNOWN' ? 'AUTH_FAIL' : cls.kind,
        errCode: cls.errCode,
        errno: cls.errno, syscall: cls.syscall, address: cls.address, port: cls.port,
        attempts: extractAttempts(e) ?? FETCH_MAX_ATTEMPTS,
        method: 'POST',
        path: '[proxy]/token',
        durationMs: Date.now() - t0,
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError(`Naver OAuth via proxy 실패: fetch failed (${cls.errCode ?? 'unknown'})`, diag);
    }

    const text = await res.text();
    const gwTraceId = res.headers.get('GNCP-GW-Trace-ID') ?? res.headers.get('x-gncp-gw-trace-id') ?? undefined;
    if (!res.ok) {
      const diag: NaverDiagnostic = {
        kind: classifyHttpStatus(res.status, text),
        status: res.status,
        gwTraceId,
        attempts,
        bodyHead: text,
        durationMs: Date.now() - t0,
        method: 'POST',
        path: '[proxy]/token',
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError(`Naver OAuth via proxy 실패: HTTP ${res.status}`, diag);
    }

    let data: { access_token?: string; expires_in?: number };
    try { data = JSON.parse(text); } catch {
      const diag: NaverDiagnostic = { kind: 'AUTH_FAIL', bodyHead: text, status: res.status, gwTraceId };
      logNaverDiagnostic(diag);
      throw new NaverApiError('Proxy OAuth response not JSON', diag);
    }

    if (!data.access_token) {
      // #62: a 200-wrapped proxy body with no token is the false-ok case — classify
      // the body so client_secret_sign not-valid.args surfaces as AUTH_SIGN_INVALID
      // instead of a vague AUTH_FAIL.
      const bodyKind = classifyHttpStatus(res.status, text);
      const diag: NaverDiagnostic = {
        kind: bodyKind === 'UNKNOWN' ? 'AUTH_FAIL' : bodyKind,
        bodyHead: text, status: res.status, gwTraceId,
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError('Proxy OAuth response missing access_token', diag);
    }

    _cachedToken = data.access_token;
    _tokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000;
    return _cachedToken;
  }

  // [Mode 2] Direct mode: bcrypt-sign + fetch from current process IP
  const clientId     = process.env.NAVER_CLIENT_ID;
  const clientSecret = process.env.NAVER_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    const diag: NaverDiagnostic = { kind: 'AUTH_FAIL' };
    throw new NaverApiError(
      'NAVER_CLIENT_ID / NAVER_CLIENT_SECRET 환경변수가 설정되지 않았습니다. ' +
      '.env.local 파일에 추가하거나 NAVER_PROXY_URL 사용을 검토하세요.',
      diag,
    );
  }

  // Naver Commerce OAuth: bcrypt signature
  const timestamp = Date.now().toString();
  const hashed    = await bcrypt.hash(`${clientId}_${timestamp}`, clientSecret);
  const signature = Buffer.from(hashed).toString('base64');

  const t0 = Date.now();
  let res: Response;
  let attempts = 1;
  try {
    const r = await fetchNoKeepAlive(AUTH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id:          clientId,
        timestamp,
        client_secret_sign: signature,
        grant_type:         'client_credentials',
        type:               'SELF',
      }),
    }, 'POST /external/v1/oauth2/token');
    res = r.res;
    attempts = r.attempts;
  } catch (e: unknown) {
    const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
    const diag: NaverDiagnostic = {
      kind: cls.kind === 'UNKNOWN' ? 'AUTH_FAIL' : cls.kind,
      errCode: cls.errCode,
      errno: cls.errno, syscall: cls.syscall, address: cls.address, port: cls.port,
      attempts: extractAttempts(e) ?? FETCH_MAX_ATTEMPTS,
      method: 'POST',
      path: '/external/v1/oauth2/token',
      durationMs: Date.now() - t0,
    };
    logNaverDiagnostic(diag);
    throw new NaverApiError(`Naver OAuth 실패: fetch failed (${cls.errCode ?? 'unknown'})`, diag);
  }

  const text = await res.text();
  const gwTraceId = res.headers.get('GNCP-GW-Trace-ID') ?? res.headers.get('x-gncp-gw-trace-id') ?? undefined;
  if (!res.ok) {
    const diag: NaverDiagnostic = {
      kind: classifyHttpStatus(res.status, text),
      status: res.status,
      gwTraceId,
      attempts,
      bodyHead: text,
      durationMs: Date.now() - t0,
      method: 'POST',
      path: '/external/v1/oauth2/token',
    };
    logNaverDiagnostic(diag);
    throw new NaverApiError(`Naver OAuth 실패: HTTP ${res.status}`, diag);
  }

  const data = JSON.parse(text);
  _cachedToken = data.access_token as string;
  _tokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000;

  return _cachedToken;
}

// ── Generic request helper ────────────────────────────────────────────────
export async function naverRequest<T = any>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<T> {
  // §4-B — 2RPS 큐 통과. 토큰 발급은 아래에서 별도 태움.
  await throttleNaverRequest();
  const proxy = getProxyConfig();
  const t0 = Date.now();

  // [Mode 1] Proxy mode: just POST {path, method, body} - proxy handles token
  if (proxy.url) {
    let res: Response;
    let attempts = 1;
    try {
      const r = await fetchNoKeepAlive(proxy.url, {
        method: 'POST',
        headers: {
          'Content-Type':   'application/json',
          'x-proxy-secret': proxy.secret,
        },
        body: JSON.stringify({ path, method, body }),
      }, `${method} [proxy]${path}`);
      res = r.res;
      attempts = r.attempts;
    } catch (e: unknown) {
      const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
      const diag: NaverDiagnostic = {
        kind: cls.kind,
        errCode: cls.errCode,
        errno: cls.errno, syscall: cls.syscall, address: cls.address, port: cls.port,
        attempts: extractAttempts(e) ?? FETCH_MAX_ATTEMPTS,
        method, path: `[proxy]${path}`,
        durationMs: Date.now() - t0,
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError(
        `Naver API ${method} ${path} 실패 (proxy): fetch failed (${cls.errCode ?? 'unknown'})`,
        diag,
      );
    }

    const text = await res.text();
    const gwTraceId = res.headers.get('GNCP-GW-Trace-ID') ?? res.headers.get('x-gncp-gw-trace-id') ?? undefined;
    let json: any;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }

    if (!res.ok) {
      const diag: NaverDiagnostic = {
        kind: classifyHttpStatus(res.status, text),
        status: res.status,
        gwTraceId,
        attempts,
        rateLimitReplenishRate: res.headers.get('GNCP-GW-RateLimit-Replenish-Rate') ?? undefined,
        rateLimitBurstCapacity: res.headers.get('GNCP-GW-RateLimit-Burst-Capacity') ?? undefined,
        bodyHead: text,
        durationMs: Date.now() - t0,
        method, path: `[proxy]${path}`,
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError(
        `Naver API ${method} ${path} 실패 (proxy): HTTP ${res.status}`,
        diag,
      );
    }
    return json as T;
  }

  // [Mode 2] Direct mode: get token + fetch directly
  const token = await getAccessToken();

  let res: Response;
  let attempts = 1;
  try {
    const r = await fetchNoKeepAlive(`${BASE_URL}${path}`, {
      method,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type':  'application/json;charset=UTF-8',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }, `${method} ${path}`);
    res = r.res;
    attempts = r.attempts;
  } catch (e: unknown) {
    const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
    const diag: NaverDiagnostic = {
      kind: cls.kind,
      errCode: cls.errCode,
      errno: cls.errno, syscall: cls.syscall, address: cls.address, port: cls.port,
      attempts: extractAttempts(e) ?? FETCH_MAX_ATTEMPTS,
      method, path,
      durationMs: Date.now() - t0,
    };
    logNaverDiagnostic(diag);
    throw new NaverApiError(
      `Naver API ${method} ${path} 실패: fetch failed (${cls.errCode ?? 'unknown'})`,
      diag,
    );
  }

  const text = await res.text();
  const gwTraceId = res.headers.get('GNCP-GW-Trace-ID') ?? res.headers.get('x-gncp-gw-trace-id') ?? undefined;
  let json: any;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }

  if (!res.ok) {
    const diag: NaverDiagnostic = {
      kind: classifyHttpStatus(res.status, text),
      status: res.status,
      gwTraceId,
      attempts,
      rateLimitReplenishRate: res.headers.get('GNCP-GW-RateLimit-Replenish-Rate') ?? undefined,
      rateLimitBurstCapacity: res.headers.get('GNCP-GW-RateLimit-Burst-Capacity') ?? undefined,
      bodyHead: text,
      durationMs: Date.now() - t0,
      method, path,
    };
    logNaverDiagnostic(diag);
    throw new NaverApiError(
      `Naver API ${method} ${path} 실패: HTTP ${res.status}`,
      diag,
    );
  }

  return json as T;
}

// ── 2026-06-02 P0 — 네이버 이미지 업로드 (외부 URL 직접 사용 불가) ──────────
// RESEARCH §1: representativeImage.url은 반드시 "상품 이미지 다건 등록 API"
// (POST /external/v1/product-images/upload) 를 통해 반환된 shop-phinf URL만
// 허용. Supabase/S3 public URL 직접 전송 → 400 "올바른 이미지 파일이 아닙니다".
//
// proxy 모드 제약 (home-proxy.mjs 정독 결과): 기존 relay는 body를 JSON으로만
// 파싱/전송 → 멀티파트 패스스루 불가. 따라서 proxy에 전용 action 'uploadImages'
// 를 추가 (proxy가 등록 IP에서 직접 Supabase fetch + 네이버 멀티파트 업로드).
// → home-proxy.mjs 동반 수정 필수 (대표가 git pull + proxy 재시작해야 적용).

/** Sniff real image MIME from magic bytes (확장자 신뢰 금지 — RESEARCH §3). */
export function sniffImageMime(bytes: Uint8Array, fallback = 'image/jpeg'): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  return fallback;
}

function mimeToExt(mime: string): string {
  switch (mime) {
    case 'image/png': return 'png';
    case 'image/gif': return 'gif';
    case 'image/bmp': return 'bmp';
    default:          return 'jpg';
  }
}

/**
 * Upload images to Naver and return shop-phinf URLs (same order as input).
 * - proxy mode: delegate to home-proxy `action: 'uploadImages'` (multipart can't
 *   traverse the JSON relay; the proxy fetches Supabase bytes + uploads itself).
 * - direct mode: build multipart/form-data with field name "imageFiles" and
 *   per-part real MIME, POST to /external/v1/product-images/upload.
 * Naver limit: ≤10 files, <10MB total, account-level concurrency 1 (sequential).
 */
export async function uploadImagesToNaver(imageUrls: string[]): Promise<string[]> {
  const urls = imageUrls.filter(Boolean);
  if (urls.length === 0) return [];
  if (urls.length > 10) {
    throw new NaverApiError('이미지는 1회 최대 10개까지 업로드 가능합니다.', { kind: 'HTTP_ERROR' });
  }

  const proxy = getProxyConfig();
  const t0 = Date.now();

  // [Mode 1] Proxy mode: delegate the whole upload to the home proxy.
  if (proxy.url) {
    let res: Response;
    let attempts = 1;
    try {
      const r = await fetchNoKeepAlive(proxy.url, {
        method: 'POST',
        headers: {
          'Content-Type':   'application/json',
          'x-proxy-secret': proxy.secret,
        },
        body: JSON.stringify({ action: 'uploadImages', imageUrls: urls }),
      }, 'POST [proxy] uploadImages');
      res = r.res;
      attempts = r.attempts;
    } catch (e: unknown) {
      const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
      const diag: NaverDiagnostic = {
        kind: cls.kind, errCode: cls.errCode,
        errno: cls.errno, syscall: cls.syscall, address: cls.address, port: cls.port,
        attempts: extractAttempts(e) ?? FETCH_MAX_ATTEMPTS,
        method: 'POST', path: '[proxy] uploadImages', durationMs: Date.now() - t0,
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError(`이미지 업로드 실패 (proxy): fetch failed (${cls.errCode ?? 'unknown'})`, diag);
    }

    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    if (!res.ok) {
      const diag: NaverDiagnostic = {
        kind: classifyHttpStatus(res.status, text), status: res.status, attempts,
        bodyHead: text, durationMs: Date.now() - t0,
        method: 'POST', path: '[proxy] uploadImages',
      };
      logNaverDiagnostic(diag);
      throw new NaverApiError(
        `이미지 업로드 실패 (proxy): HTTP ${res.status} — ${text.slice(0, 200)}`, diag,
      );
    }
    // proxy returns Naver's pass-through { images: [{ url }] } or { error }.
    const out: string[] = Array.isArray(json?.images)
      ? json.images.map((i: any) => i?.url).filter(Boolean)
      : [];
    if (out.length === 0) {
      const diag: NaverDiagnostic = { kind: 'HTTP_ERROR', bodyHead: text, method: 'POST', path: '[proxy] uploadImages' };
      logNaverDiagnostic(diag);
      throw new NaverApiError(`이미지 업로드 응답에 URL 없음 (proxy): ${text.slice(0, 200)}`, diag);
    }
    return out;
  }

  // [Mode 2] Direct mode: build multipart locally + POST from current IP.
  const token = await getAccessToken();
  const form = new FormData();
  for (const url of urls) {
    const r = await fetch(url);
    if (!r.ok) {
      throw new NaverApiError(`이미지 원본 fetch 실패: ${url} (HTTP ${r.status})`, { kind: 'HTTP_ERROR', status: r.status });
    }
    const buf = new Uint8Array(await r.arrayBuffer());
    const mime = sniffImageMime(buf, r.headers.get('content-type') ?? 'image/jpeg');
    const blob = new Blob([buf], { type: mime });
    form.append('imageFiles', blob, `image.${mimeToExt(mime)}`);
  }

  let res: Response;
  try {
    // NOTE: do NOT set Content-Type manually — fetch derives the multipart
    // boundary from the FormData body (RESEARCH §Details).
    res = await fetch(`${BASE_URL}/v1/product-images/upload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Connection': 'close' },
      body: form,
      keepalive: false,
    });
  } catch (e: unknown) {
    const cls = classifyFetchFailure((e as { cause?: unknown }).cause);
    const diag: NaverDiagnostic = {
      kind: cls.kind, errCode: cls.errCode, syscall: cls.syscall, address: cls.address, port: cls.port,
      method: 'POST', path: '/v1/product-images/upload', durationMs: Date.now() - t0,
    };
    logNaverDiagnostic(diag);
    throw new NaverApiError(`이미지 업로드 실패: fetch failed (${cls.errCode ?? 'unknown'})`, diag);
  }

  const text = await res.text();
  let json: any;
  try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!res.ok) {
    const diag: NaverDiagnostic = {
      kind: classifyHttpStatus(res.status, text), status: res.status,
      gwTraceId: res.headers.get('GNCP-GW-Trace-ID') ?? undefined,
      bodyHead: text, durationMs: Date.now() - t0,
      method: 'POST', path: '/v1/product-images/upload',
    };
    logNaverDiagnostic(diag);
    throw new NaverApiError(`이미지 업로드 실패: HTTP ${res.status} — ${text.slice(0, 200)}`, diag);
  }
  const out: string[] = Array.isArray(json?.images)
    ? json.images.map((i: any) => i?.url).filter(Boolean)
    : [];
  if (out.length === 0) {
    throw new NaverApiError(`이미지 업로드 응답에 URL 없음: ${text.slice(0, 200)}`, { kind: 'HTTP_ERROR', bodyHead: text });
  }
  return out;
}

// ── Connectivity check (call before any real request) ────────────────────
export async function checkNaverConnection(): Promise<{
  ok: boolean;
  sellerId?: string;
  error?: string;
}> {
  try {
    const data = await naverRequest<any>('GET', '/v1/seller/channels');
    return { ok: true, sellerId: data?.sellerId ?? data?.content?.[0]?.channelNo };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}

// ── PROXY-HEALTH (#204, PROXY_HEALTH_SPEC_2026-07-07) ────────────────────────
// The Naver proxy (home Mac / Tailscale Funnel) is the single point of failure
// for every Naver integration. When it goes down silently (ECONNRESET), order
// and product sync stop but the app shows nothing. This coarse health check
// runs one lightweight Naver call and maps the fine-grained NaverFailKind
// classifier (#181) onto the five operator-actionable error classes the
// dashboard banner surfaces. Detect -> surface -> guide (3-tier, #204).
// The five-class taxonomy is layered by where the failure originates — the
// proxy transport (Tailscale Funnel / secret gate) vs Naver itself — so the
// dashboard can name a concrete remediation instead of a vague "error"
// (PROXY_INCIDENT_RUNBOOK_2026-07-08 §3, #204/#206).
export type NaverHealthErrorClass =
  | 'FUNNEL_DOWN'         // proxy returned 503 — Tailscale Funnel serve stopped (needs `serve reset`)
  | 'PROXY_DOWN'          // ECONNRESET / timeout / DNS — proxy/Funnel unreachable
  | 'PROXY_AUTH'          // proxy returned 401 — x-proxy-secret mismatch (app vs proxy)
  | 'IP_NOT_ALLOWED'      // Naver: request left an unregistered (non-KR) IP
  | 'AUTH_SIGN_INVALID'   // Naver: token / client_secret_sign invalid
  | 'RATE_LIMIT'          // Naver: 429 — transient, self-recovers
  | 'NAVER_ERROR';        // any other Naver-side failure

export interface NaverHealthResult {
  healthy: boolean;
  errorClass?: NaverHealthErrorClass;
  message?: string;
  checkedAt: string;      // ISO — when this check actually ran
  /** D-IP-2: the home proxy's current public IP, reported only on IP_NOT_ALLOWED
   *  so the operator knows exactly which IP to register in Commerce API Center. */
  proxyPublicIp?: string;
}

// Map the fine-grained classifier (kind) + raw transport status onto the coarse
// operator-facing error class. Layered precedence (runbook §3):
//   1. Naver body-detected kinds (IP / secret-sign / rate) — specific, win over
//      a raw status (a Naver secret-sign failure can arrive as HTTP 401 and must
//      NOT be read as a proxy-secret mismatch).
//   2. Proxy transport statuses — 503 = Funnel serve stopped, 401 = secret gate.
//   3. Network-level unreachability — ECONNRESET / timeout / DNS.
//   4. Everything else — Naver-side generic.
function mapToHealthClass(kind: NaverFailKind, status?: number): NaverHealthErrorClass {
  if (kind === 'IP_NOT_ALLOWED')    return 'IP_NOT_ALLOWED';
  if (kind === 'AUTH_SIGN_INVALID') return 'AUTH_SIGN_INVALID';
  if (kind === 'RATE_LIMIT')        return 'RATE_LIMIT';
  if (status === 503)               return 'FUNNEL_DOWN';
  if (status === 401)               return 'PROXY_AUTH';
  if (kind === 'NETWORK_RESET' || kind === 'NETWORK_TIMEOUT' || kind === 'DNS_FAIL') {
    return 'PROXY_DOWN';
  }
  // APP_STATUS_INVALID / AUTH_FAIL / HTTP_ERROR / UNKNOWN — Naver-side; the
  // caller carries the concrete message where one exists.
  return 'NAVER_ERROR';
}

// Short honest server-side message per class (fallback for non-dashboard
// consumers; the dashboard banner renders its own richer i18n guidance).
const HEALTH_CLASS_MESSAGE: Record<NaverHealthErrorClass, string> = {
  FUNNEL_DOWN:       'Tailscale Funnel serve가 멈췄습니다(503). 홈 Mac에서 serve reset 후 재수립이 필요합니다.',
  PROXY_DOWN:        '네이버 프록시/Funnel에 연결할 수 없습니다. 홈 프록시(맥/Tailscale) 상태를 확인해 주세요.',
  PROXY_AUTH:        '프록시 시크릿이 일치하지 않습니다(401). 앱과 프록시의 시크릿 값을 맞춰 주세요.',
  IP_NOT_ALLOWED:    '네이버가 요청 IP를 차단했습니다. 국내 IP 재등록이 필요합니다.',
  AUTH_SIGN_INVALID: '네이버 인증(토큰/시크릿 서명)이 유효하지 않습니다. 키 값을 확인해 주세요.',
  RATE_LIMIT:        '네이버 호출 한도에 도달했습니다. 잠시 후 자동 복구됩니다.',
  NAVER_ERROR:       '네이버 연동에 문제가 발생했습니다.',
};

/**
 * One lightweight Naver call (GET /v1/seller/channels) to verify proxy + token
 * + IP are all alive. Returns a coarse health verdict with an operator-facing
 * error class layered by failure origin. Never throws — a failed check is a
 * healthy=false result.
 */
export async function checkNaverHealth(): Promise<NaverHealthResult> {
  const checkedAt = new Date().toISOString();
  try {
    await naverRequest<any>('GET', '/v1/seller/channels');
    return { healthy: true, checkedAt };
  } catch (e: unknown) {
    const kind: NaverFailKind =
      e instanceof NaverApiError ? e.diagnostic.kind : 'UNKNOWN';
    const status = e instanceof NaverApiError ? e.diagnostic.status : undefined;
    const errorClass = mapToHealthClass(kind, status);
    // Prefer the concrete operator message for the app-status family so a
    // NAVER_ERROR verdict still tells the operator what to fix.
    const message =
      errorClass === 'NAVER_ERROR' && e instanceof NaverApiError && isNaverAppStatusInvalid(e)
        ? NAVER_APP_STATUS_USER_MESSAGE
        : HEALTH_CLASS_MESSAGE[errorClass];
    const proxyPublicIp = errorClass === 'IP_NOT_ALLOWED' ? await fetchProxyPublicIp() : undefined;
    return { healthy: false, errorClass, message, checkedAt, ...(proxyPublicIp ? { proxyPublicIp } : {}) };
  }
}

/** Ask the home proxy (unauthenticated GET /health) for its public IP. Never throws. */
async function fetchProxyPublicIp(): Promise<string | undefined> {
  const { url } = getProxyConfig();
  if (!url) return undefined;
  try {
    const r = await fetch(new URL('/health', url).toString(), { signal: AbortSignal.timeout(5000), cache: 'no-store' });
    if (!r.ok) return undefined;
    const j = (await r.json()) as { public_ip?: unknown };
    return typeof j.public_ip === 'string' && /^\d{1,3}(\.\d{1,3}){3}$/.test(j.public_ip) ? j.public_ip : undefined;
  } catch {
    return undefined;
  }
}

// ── Product APIs ──────────────────────────────────────────────────────────

export interface NaverProductOrigin {
  originAreaCode: string;
  content?: string;
  plural?: boolean;
  importer?: string;
}

export interface NaverProductPayload {
  // Required
  originProduct: {
    statusType:       'SALE' | 'SUSPENSION' | 'CLOSE';
    saleType:         'NEW' | 'USED';
    leafCategoryId:   string;
    name:             string;
    detailContent:    string;
    images:           { representativeImageUrl: string; optionalImageUrls?: string[] };
    salePrice:        number;
    stockQuantity:    number;
    // Optional
    deliveryInfo?:    { deliveryType: string; deliveryAttributeType: string; deliveryFee?: any };
    afterServiceInfo?:{ afterServiceTelephoneNumber: string; afterServiceGuideContent: string };
    productLogistics?: NaverProductOrigin[];
    sellerProductCode?: string;
    brandCertificationNo?: string;
  };
  smartstoreChannelProduct: {
    naverShoppingRegistration: boolean;
    channelProductDisplayStatusType: 'ON' | 'OFF';
  };
}

/** Register a new product -> returns naverProductId */
export async function registerProduct(payload: NaverProductPayload): Promise<string> {
  const data = await naverRequest<any>('POST', '/v2/products', payload);
  return data.productNo ?? data.originProductNo ?? data.id;
}

/** Get product detail */
export async function getProduct(productNo: string): Promise<any> {
  return naverRequest('GET', `/v2/products/origin-products/${productNo}`);
}

// ── PRODUCT-LINK (PL-1) — read-only listing + channel→origin normalization ──
// Naver has no product-change webhook; the store product list is a POST search
// (Spring Page shape). PL-1 uses these GET/search only (no write). Research §3.

export interface NaverProductSearchParams {
  page?: number;                 // 1-based
  size?: number;                 // page size (upper bound verified live — research §8)
  productStatusTypes?: string[]; // e.g. ['SALE']
}

/** List my store products. POST /v1/products/search (body + paging). Read-only. */
export async function searchProducts(params: NaverProductSearchParams = {}): Promise<any> {
  const body = {
    productStatusTypes: params.productStatusTypes ?? ['SALE'],
    page: params.page ?? 1,
    size: params.size ?? 50,
  };
  return naverRequest('POST', '/v1/products/search', body);
}

/**
 * Channel product detail — normalizes a directly-entered channelProductNo (the
 * number the operator sees in the store URL) to its originProductNo.
 */
export async function getChannelProduct(channelProductNo: string): Promise<any> {
  return naverRequest('GET', `/v2/products/channel-products/${channelProductNo}`);
}

// ── Order APIs ────────────────────────────────────────────────────────────

export interface NaverOrderSearchParams {
  from: string;      // KST ISO datetime e.g. 2026-03-01T00:00:00.000+09:00
  to?:  string;
  pageNum?: number;
  pageSize?: number; // max 300
}

/**
 * Fetch orders CREATED within a time window (order-date query), for the dashboard
 * "today's orders" summary.
 * Endpoint: GET /v1/pay-order/seller/product-orders — Naver REQUIRES `from` (the
 * live 400 body is `"from 필드는 필수값 입니다"`). This queries by ORDER/CREATE date,
 * so it does NOT capture state transitions of older orders — that is what the
 * last-changed flow below (getChangedOrderIds + getOrderDetails, #192) is for.
 */
export async function getOrders(params: NaverOrderSearchParams): Promise<any> {
  const q = new URLSearchParams({
    from: params.from,
    ...(params.to      ? { to:      params.to }             : {}),
    ...(params.pageNum ? { pageNum:  String(params.pageNum)  } : {}),
    ...(params.pageSize ? { pageSize: String(params.pageSize) } : {}),
  });
  return naverRequest('GET', `/v1/pay-order/seller/product-orders?${q}`);
}

// ── Last-changed order flow (#192) — captures state transitions ────────────
// The correct source for sync: query by CHANGE time (not create time), then pull
// full details. Live-verified shapes (2026-07-06, proxy path):
//   1. GET  /v1/pay-order/seller/product-orders/last-changed-statuses
//        ?lastChangedFrom=&lastChangedTo=   (window MUST be <= 24h; code 104140
//        "조회 날짜가 유효하지 않습니다" otherwise) →
//        { data: { lastChangeStatuses: [{ productOrderId, lastChangedType,
//          productOrderStatus, lastChangedDate, ... }], count } }
//   2. POST /v1/pay-order/seller/product-orders/query { productOrderIds: [...] } →
//        { data: [{ order, productOrder, delivery, currentClaim? }] }

interface LastChangedStatus { productOrderId?: string }

/** Changed productOrderIds in a <=24h window (state transitions). */
export async function getChangedOrderIds(from: string, to: string): Promise<string[]> {
  const q = new URLSearchParams({ lastChangedFrom: from, lastChangedTo: to });
  const r = await naverRequest<{ data?: { lastChangeStatuses?: LastChangedStatus[] } }>(
    'GET', `/v1/pay-order/seller/product-orders/last-changed-statuses?${q}`,
  );
  const list = r?.data?.lastChangeStatuses ?? [];
  return list.map((x) => String(x.productOrderId ?? '')).filter(Boolean);
}

/** Full order details for a batch of productOrderIds (max 300 per Naver call). */
export async function getOrderDetails(productOrderIds: string[]): Promise<any[]> {
  if (productOrderIds.length === 0) return [];
  const r = await naverRequest<{ data?: any[] }>(
    'POST', `/v1/pay-order/seller/product-orders/query`, { productOrderIds } as unknown as undefined,
  );
  return r?.data ?? [];
}

// ── Today's order summary: shared server-side cache ─────────────────────────
// DASHBOARD_RATE_LIMIT_FIX_2026-12-13: every page polls /api/dashboard/stats
// (sidebar badges + dashboard, 60s SWR, revalidate on focus), and each call
// used to hit the Naver order API directly. With several tabs or devices open
// this burst past the Naver rate limit (prod 2026-12-12 ~20:24 KST: 100+
// 429 RATE_LIMIT responses in about a minute). One cached summary per warm
// instance, shared in-flight request, and a short failure cache keep the
// dashboard to at most ~1 Naver call per minute per instance.
type TodayOrderSummary = { count: number; revenue: number; paidAmount: number };

const TODAY_SUMMARY_TTL_MS = 60_000;
const TODAY_SUMMARY_ERROR_TTL_MS = 30_000;

let todaySummaryCache:
  | { status: 'ok'; at: number; kstDay: number; value: TodayOrderSummary }
  | { status: 'error'; at: number; kstDay: number; error: unknown }
  | null = null;
let todaySummaryInFlight: Promise<TodayOrderSummary> | null = null;

function currentKstDay(nowMs: number): number {
  return Math.floor((nowMs + 9 * 60 * 60 * 1000) / 86400000);
}

/**
 * Get today's order summary (count + revenue) for dashboard.
 * Cached for 60s (failures for 30s) and de-duplicated while in flight.
 * Failures are re-thrown from the cache unchanged so the stats route keeps
 * classifying them honestly (#62/#82) instead of showing fake zeros.
 */
export async function getTodayOrderSummary(): Promise<TodayOrderSummary> {
  const nowMs = Date.now();
  const kstDay = currentKstDay(nowMs);
  const cached = todaySummaryCache;
  if (cached && cached.kstDay === kstDay) {
    const age = nowMs - cached.at;
    // String discriminant: tsconfig has strict=false, so boolean literal
    // discriminants do not narrow.
    if (cached.status === 'ok') {
      if (age < TODAY_SUMMARY_TTL_MS) return cached.value;
    } else if (age < TODAY_SUMMARY_ERROR_TTL_MS) {
      throw cached.error;
    }
  }
  if (todaySummaryInFlight) return todaySummaryInFlight;

  todaySummaryInFlight = fetchTodayOrderSummary()
    .then((value) => {
      todaySummaryCache = { status: 'ok', at: Date.now(), kstDay, value };
      return value;
    })
    .catch((error: unknown) => {
      todaySummaryCache = { status: 'error', at: Date.now(), kstDay, error };
      throw error;
    })
    .finally(() => {
      todaySummaryInFlight = null;
    });
  return todaySummaryInFlight;
}

async function fetchTodayOrderSummary(): Promise<TodayOrderSummary> {
  // KST today 00:00 ~ now
  const now   = new Date();
  const kstOffset = 9 * 60 * 60 * 1000;
  const todayKST  = new Date(Math.floor((now.getTime() + kstOffset) / 86400000) * 86400000 - kstOffset);
  // ORDER_WINDOW_KST_FIX_2026-12-09 — shift the clock to KST before labelling it +09:00.
  const fmt = (d: Date) => new Date(d.getTime() + kstOffset).toISOString().replace('Z', '+09:00');

  try {
    const data = await getOrders({
      from: fmt(todayKST),
      to:   fmt(now),
      pageSize: 300,
    });
    // Naver API response: { data: { contents: [...] } }
    const inner = data?.data ?? {};
    const orders: any[] = inner?.contents ?? inner?.data ?? data?.content ?? data?.productOrders ?? [];
    const revenue    = orders.reduce((s: number, o: any) => s + Number(o.totalPaymentAmount ?? o.paymentAmount ?? 0), 0);
    const paidAmount = orders.reduce((s: number, o: any) => s + Number(o.paymentAmount ?? 0), 0);
    return { count: orders.length, revenue, paidAmount };
  } catch (e) {
    // #62/#82: do NOT swallow into fake zeros here — that masked AUTH_SIGN_INVALID /
    // APP_STATUS_INVALID and made the stats route's classification catch dead code.
    // Propagate so the single caller (dashboard stats) classifies the failure and
    // owns its own 0 fallback honestly.
    throw e;
  }
}

// ── Inventory APIs ────────────────────────────────────────────────────────
//
// ★ CRITICAL — Naver v2 PUT /v2/products/origin-products/{no} is a FULL REPLACE
//   (commerce-api discussion #1650): fields omitted from the request body are
//   REMOVED from the live product. A naive partial PUT of just
//   `{ originProduct: { stockQuantity } }` therefore wipes name / salePrice /
//   images / options / origin / detailContent — the entire listing degrades.
//
//   Safe pattern (this module, 2026-06-06): read the CURRENT full Naver state
//   via GET, override ONLY stockQuantity, then PUT the merged full payload. This
//   preserves every existing field (including any Naver-side manual edits) and
//   never re-uploads images. It is strictly safer than rebuilding from the DB
//   (which would clobber Naver-side state with possibly-stale local values and
//   force an image re-upload on every stock change).
//
//   Trade-off vs DB rebuild (buildNaverProductPayload, used by register/update
//   routes): GET-merge depends on Naver echoing a PUT-compatible originProduct
//   shape. If a read-only field in the GET body is rejected by PUT, the update
//   errors out (no mutation) rather than corrupting data — a safe failure mode.

export interface StockUpdateResult {
  productNo: string;
  previousStock: number | null;   // stock read back from Naver (null if absent)
  newStock: number;
  applied: boolean;               // true only when a real PUT was sent
  dryRun: boolean;
  preservedFieldCount: number;    // originProduct top-level keys carried through
}

/**
 * Update stock quantity for a product WITHOUT dropping any other field.
 *
 * Reads the current full product from Naver (GET), overrides only
 * stockQuantity, and PUTs the merged full payload back. Never sends a partial
 * payload — see the module note above for why that would corrupt the listing.
 *
 * @param opts.dryRun  When true, performs the GET + merge and returns the
 *                     would-be result WITHOUT the PUT (no mutation). Used to
 *                     verify the merge before any irreversible write.
 */
export async function updateStock(
  productNo: string,
  stockQuantity: number,
  opts: { dryRun?: boolean } = {},
): Promise<StockUpdateResult> {
  if (!productNo) {
    throw new NaverApiError(
      '재고 수정 불가 — productNo(naverProductId)가 비어 있습니다 (미등록 상품).',
      { kind: 'HTTP_ERROR' },
    );
  }
  if (!Number.isFinite(stockQuantity) || stockQuantity < 0) {
    throw new NaverApiError(
      `재고 수정 불가 — stockQuantity 값이 올바르지 않습니다 (${stockQuantity}).`,
      { kind: 'HTTP_ERROR' },
    );
  }

  // 1. Read current full Naver state — never blind partial-PUT.
  const current = await getProduct(productNo);
  const originProduct = current?.originProduct;
  if (!originProduct || typeof originProduct !== 'object') {
    throw new NaverApiError(
      `재고 수정 중단 — GET origin-products/${productNo} 응답에 originProduct가 없어 ` +
      '전체 페이로드를 보존할 수 없습니다 (부분 PUT 금지).',
      { kind: 'HTTP_ERROR' },
    );
  }

  const previousStock =
    typeof originProduct.stockQuantity === 'number' ? originProduct.stockQuantity : null;

  // 2. Merge: preserve EVERY existing field, override only stockQuantity.
  const mergedOrigin = { ...originProduct, stockQuantity };
  const payload: Record<string, unknown> = { originProduct: mergedOrigin };
  // Carry channel-product blocks back unchanged so the PUT stays a true superset.
  if (current.smartstoreChannelProduct) payload.smartstoreChannelProduct = current.smartstoreChannelProduct;

  const result: StockUpdateResult = {
    productNo,
    previousStock,
    newStock: stockQuantity,
    applied: false,
    dryRun: opts.dryRun === true,
    preservedFieldCount: Object.keys(mergedOrigin).length,
  };

  // 3. dryRun stops before the irreversible PUT.
  if (opts.dryRun) return result;

  // 4. Full-payload PUT — full replace that preserves all fields.
  await naverRequest('PUT', `/v2/products/origin-products/${productNo}`, payload);
  result.applied = true;
  return result;
}

/**
 * Force a product to OUTOFSTOCK in Naver Commerce by setting stockQuantity=0.
 * Naver flips statusType to OUTOFSTOCK automatically when stock reaches zero,
 * which is the seller-controllable path for OUTOFSTOCK (that value is
 * stock-derived and not directly settable). NOTE: SALE / SUSPENSION / CLOSE ARE
 * settable directly via the product PUT payload (originProduct.statusType) — the
 * update route's full-replace PUT emits statusType='SALE', which releases a
 * 판매중지(SUSPENSION). Only OUTOFSTOCK is read-only here.
 * Routes through the safe GET-merge updateStock so the rest of the listing is
 * preserved. Throws on any Commerce API error so the caller can decide whether
 * to surface a partial-success message.
 */
export async function setProductOutOfStock(
  productNo: string,
  opts: { dryRun?: boolean } = {},
): Promise<StockUpdateResult> {
  return updateStock(productNo, 0, opts);
}

// ── Price / status GET-merge (규칙 3-7 · §4-C systemic #62) ────────────────
// Same FULL-REPLACE hazard as stock: PUT /v2/products/origin-products/{no} drops
// any omitted field. The bulk sync route used to blind-PUT a partial payload
// (empty detailContent / representativeImageUrl / leafCategoryId) which would
// wipe the whole listing. This helper reads the CURRENT full Naver state, then
// overrides ONLY salePrice and/or statusType, and PUTs the merged full payload —
// preserving every other field (name, images, options, origin, notice, detail).

export interface PriceStatusUpdateResult {
  productNo: string;
  previousSalePrice: number | null;
  previousStatusType: string | null;
  newSalePrice: number | null;      // null = 미변경
  newStatusType: string | null;     // null = 미변경
  applied: boolean;                 // true only when a real PUT was sent
  dryRun: boolean;
  preservedFieldCount: number;      // originProduct top-level keys carried through
}

/**
 * Update salePrice and/or statusType WITHOUT dropping any other field.
 *
 * Reads the current full product from Naver (GET), overrides only the provided
 * fields, and PUTs the merged full payload back. Never sends a partial payload.
 * Both overrides optional — omit one to leave it exactly as Naver has it.
 *
 * @param opts.dryRun  GET + merge only, no PUT (verify the merge before write).
 */
export async function updateProductPriceStatus(
  productNo: string,
  overrides: { salePrice?: number; statusType?: 'SALE' | 'SUSPENSION' | 'CLOSE' },
  opts: { dryRun?: boolean } = {},
): Promise<PriceStatusUpdateResult> {
  if (!productNo) {
    throw new NaverApiError(
      '상품 수정 불가 — productNo(naverProductId)가 비어 있습니다 (미등록 상품).',
      { kind: 'HTTP_ERROR' },
    );
  }
  if (overrides.salePrice !== undefined && (!Number.isFinite(overrides.salePrice) || overrides.salePrice <= 0)) {
    throw new NaverApiError(
      `상품 수정 불가 — salePrice 값이 올바르지 않습니다 (${overrides.salePrice}).`,
      { kind: 'HTTP_ERROR' },
    );
  }

  // 1. Read current full Naver state — never blind partial-PUT.
  const current = await getProduct(productNo);
  const originProduct = current?.originProduct;
  if (!originProduct || typeof originProduct !== 'object') {
    throw new NaverApiError(
      `상품 수정 중단 — GET origin-products/${productNo} 응답에 originProduct가 없어 ` +
      '전체 페이로드를 보존할 수 없습니다 (부분 PUT 금지).',
      { kind: 'HTTP_ERROR' },
    );
  }

  const previousSalePrice =
    typeof originProduct.salePrice === 'number' ? originProduct.salePrice : null;
  const previousStatusType =
    typeof originProduct.statusType === 'string' ? originProduct.statusType : null;

  // 2. Merge: preserve EVERY existing field, override only provided ones.
  const mergedOrigin: Record<string, unknown> = { ...originProduct };
  if (overrides.salePrice !== undefined)  mergedOrigin.salePrice  = overrides.salePrice;
  if (overrides.statusType !== undefined) mergedOrigin.statusType = overrides.statusType;
  const payload: Record<string, unknown> = { originProduct: mergedOrigin };
  // Carry channel-product blocks back unchanged so the PUT stays a true superset.
  if (current.smartstoreChannelProduct) payload.smartstoreChannelProduct = current.smartstoreChannelProduct;

  const result: PriceStatusUpdateResult = {
    productNo,
    previousSalePrice,
    previousStatusType,
    newSalePrice:  overrides.salePrice  ?? null,
    newStatusType: overrides.statusType ?? null,
    applied: false,
    dryRun: opts.dryRun === true,
    preservedFieldCount: Object.keys(mergedOrigin).length,
  };

  // 3. dryRun stops before the irreversible PUT.
  if (opts.dryRun) return result;

  // 4. Full-payload PUT — full replace that preserves all fields.
  await naverRequest('PUT', `/v2/products/origin-products/${productNo}`, payload);
  result.applied = true;
  return result;
}

// ── Assets (대표이미지 / 상세) GET-merge (규칙 3-7 · publish-assets systemic #62) ──
// Same FULL-REPLACE hazard as stock/price: PUT /v2/products/origin-products/{no}
// drops any omitted field. The publish-assets route used to blind-PUT a partial
// payload ({ originProduct: { images: { representativeImageUrl }, detailContent } })
// on the FALSE premise that "Naver accepts partial updates on this endpoint" — the
// exact misconception rule 3-7 corrects. That partial PUT would wipe name /
// salePrice / options / origin / notice on every asset publish. This helper reads
// the CURRENT full Naver state, then overrides ONLY the representative image and/or
// detailContent, and PUTs the merged full payload — preserving every other field
// (including optionalImages).

export interface AssetsUpdateResult {
  productNo: string;
  previousRepresentativeImageUrl: string | null;
  newRepresentativeImageUrl: string | null;   // null = 미변경
  detailContentUpdated: boolean;
  applied: boolean;                 // true only when a real PUT was sent
  dryRun: boolean;
  preservedFieldCount: number;      // originProduct top-level keys carried through
}

/**
 * Update the representative image and/or detailContent WITHOUT dropping any other
 * field.
 *
 * Reads the current full product from Naver (GET), overrides only the provided
 * asset fields, and PUTs the merged full payload back. Never sends a partial
 * payload — see the module note above for why that would corrupt the listing.
 * optionalImages and every other originProduct field survive untouched.
 *
 * @param opts.dryRun  GET + merge only, no PUT (verify the merge before write).
 */
export async function updateProductAssets(
  productNo: string,
  overrides: { representativeImageUrl?: string; detailContent?: string },
  opts: { dryRun?: boolean } = {},
): Promise<AssetsUpdateResult> {
  if (!productNo) {
    throw new NaverApiError(
      '이미지/상세 수정 불가 — productNo(naverProductId)가 비어 있습니다 (미등록 상품).',
      { kind: 'HTTP_ERROR' },
    );
  }
  if (overrides.representativeImageUrl === undefined && overrides.detailContent === undefined) {
    throw new NaverApiError(
      '이미지/상세 수정 불가 — representativeImageUrl / detailContent 중 최소 1개가 필요합니다.',
      { kind: 'HTTP_ERROR' },
    );
  }
  if (
    overrides.representativeImageUrl !== undefined &&
    !/^https:\/\//.test(overrides.representativeImageUrl)
  ) {
    throw new NaverApiError(
      '이미지/상세 수정 불가 — representativeImageUrl 값이 https URL이 아닙니다.',
      { kind: 'HTTP_ERROR' },
    );
  }

  // 1. Read current full Naver state — never blind partial-PUT.
  const current = await getProduct(productNo);
  const originProduct = current?.originProduct;
  if (!originProduct || typeof originProduct !== 'object') {
    throw new NaverApiError(
      `이미지/상세 수정 중단 — GET origin-products/${productNo} 응답에 originProduct가 없어 ` +
      '전체 페이로드를 보존할 수 없습니다 (부분 PUT 금지).',
      { kind: 'HTTP_ERROR' },
    );
  }

  const currentImages =
    originProduct.images && typeof originProduct.images === 'object'
      ? (originProduct.images as Record<string, unknown>)
      : {};
  const previousRepresentativeImageUrl: string | null =
    (currentImages.representativeImage as { url?: string } | undefined)?.url ??
    (typeof currentImages.representativeImageUrl === 'string'
      ? (currentImages.representativeImageUrl as string)
      : null) ??
    null;

  // 2. Merge: preserve EVERY existing field; override only the representative
  //    image and/or detailContent. optionalImages + all other keys survive.
  const mergedOrigin: Record<string, unknown> = { ...originProduct };
  if (overrides.representativeImageUrl !== undefined) {
    const mergedImages: Record<string, unknown> = {
      ...currentImages,
      // Canonical PUT shape (buildNaverProductPayload) — { representativeImage: { url } }.
      representativeImage: { url: overrides.representativeImageUrl },
    };
    // Drop the legacy flat mirror if Naver echoed it, so the two shapes cannot disagree.
    delete mergedImages.representativeImageUrl;
    mergedOrigin.images = mergedImages;
  }
  if (overrides.detailContent !== undefined) {
    mergedOrigin.detailContent = overrides.detailContent;
  }
  const payload: Record<string, unknown> = { originProduct: mergedOrigin };
  // Carry channel-product blocks back unchanged so the PUT stays a true superset.
  if (current.smartstoreChannelProduct) payload.smartstoreChannelProduct = current.smartstoreChannelProduct;

  const result: AssetsUpdateResult = {
    productNo,
    previousRepresentativeImageUrl,
    newRepresentativeImageUrl: overrides.representativeImageUrl ?? null,
    detailContentUpdated: overrides.detailContent !== undefined,
    applied: false,
    dryRun: opts.dryRun === true,
    preservedFieldCount: Object.keys(mergedOrigin).length,
  };

  // 3. dryRun stops before the irreversible PUT.
  if (opts.dryRun) return result;

  // 4. Full-payload PUT — full replace that preserves all fields.
  await naverRequest('PUT', `/v2/products/origin-products/${productNo}`, payload);
  result.applied = true;
  return result;
}

/** Bulk inventory update for multiple products */
export async function bulkUpdateStock(
  items: Array<{ productNo: string; stockQuantity: number }>,
  opts: { dryRun?: boolean } = {},
): Promise<{
  success: string[];
  skipped: Array<{ productNo: string; reason: string }>;
  failed: Array<{ productNo: string; error: string }>;
}> {
  const results = {
    success: [] as string[],
    skipped: [] as Array<{ productNo: string; reason: string }>,
    failed: [] as Array<{ productNo: string; error: string }>,
  };
  // Naver has no bulk stock endpoint — run sequentially with error isolation.
  // Each item still goes through the safe GET-merge path (full-payload PUT).
  for (const item of items) {
    if (!item.productNo) {
      // Unregistered product — skip rather than blind-PUT.
      results.skipped.push({ productNo: item.productNo, reason: 'no naverProductId' });
      continue;
    }
    try {
      await updateStock(item.productNo, item.stockQuantity, opts);
      results.success.push(item.productNo);
    } catch (e: any) {
      results.failed.push({ productNo: item.productNo, error: e?.message ?? String(e) });
    }
  }
  return results;
}

// ── Bidirectional sync integrity (T2.5 seed) ──────────────────────────────
// There is no reverse pull (Naver -> app) today, so the app DB and the live
// Naver listing can silently drift. This helper reads the current Naver state
// and diffs the commonly-drifting fields against what the app expects, so a
// caller can detect drift BEFORE an update/stock PUT overwrites it. Read-only:
// it never mutates Naver. Full reverse-sync (persisting Naver -> DB) is a
// follow-up track; this is the minimal diff primitive that track builds on.

export interface NaverFieldDiff {
  field: string;
  naver: unknown;   // value currently on Naver
  app: unknown;     // value the app expected
}

export interface NaverProductDiffResult {
  productNo: string;
  inSync: boolean;
  diffs: NaverFieldDiff[];
  naverSnapshot: {
    name: string | null;
    salePrice: number | null;
    stockQuantity: number | null;
    statusType: string | null;
    representativeImageUrl: string | null;
  };
}

/**
 * Diff the live Naver product against app-side expected values. Only the
 * fields actually provided in `appExpected` are compared. Read-only (GET).
 */
export async function diffNaverProduct(
  productNo: string,
  appExpected: Partial<{
    name: string;
    salePrice: number;
    stockQuantity: number;
    statusType: string;
    representativeImageUrl: string;
  }>,
): Promise<NaverProductDiffResult> {
  if (!productNo) {
    throw new NaverApiError('diffNaverProduct 불가 — productNo가 비어 있습니다.', { kind: 'HTTP_ERROR' });
  }
  const current = await getProduct(productNo);
  const op = current?.originProduct ?? {};
  const repImg: string | null =
    op?.images?.representativeImage?.url ??
    op?.images?.representativeImageUrl ??
    null;

  const naverSnapshot = {
    name:            typeof op.name === 'string' ? op.name : null,
    salePrice:       typeof op.salePrice === 'number' ? op.salePrice : null,
    stockQuantity:   typeof op.stockQuantity === 'number' ? op.stockQuantity : null,
    statusType:      typeof op.statusType === 'string' ? op.statusType : null,
    representativeImageUrl: repImg,
  };

  const diffs: NaverFieldDiff[] = [];
  const cmp = (field: string, naver: unknown, app: unknown) => {
    if (app !== undefined && naver !== app) diffs.push({ field, naver, app });
  };
  cmp('name',                   naverSnapshot.name,                   appExpected.name);
  cmp('salePrice',              naverSnapshot.salePrice,              appExpected.salePrice);
  cmp('stockQuantity',          naverSnapshot.stockQuantity,          appExpected.stockQuantity);
  cmp('statusType',             naverSnapshot.statusType,             appExpected.statusType);
  cmp('representativeImageUrl', naverSnapshot.representativeImageUrl, appExpected.representativeImageUrl);

  return { productNo, inSync: diffs.length === 0, diffs, naverSnapshot };
}

// ── PRODUCT-LINK PL-2 — status push (품절/재판매/판매중지) via GET-merge full-replace ──
// First Naver WRITE path. Safety: full GET-merge (#196 — never partial-PUT),
// no arbitrary stock-quantity push (#197 — OUTOFSTOCK is exactly stock=0 for a
// deliberate 품절, and option products go OOS via optionCombinations, not the
// top-level stockQuantity, per the live-verified shape, #181). seoInfo and every
// other field are carried through unchanged. dryRun stops before the PUT.
//
// 세 target의 성격이 다르다(#197/#277):
//   - OUTOFSTOCK : statusType는 재고 파생값이라 직접 못 쓴다. 재고를 0으로 만들면
//                  네이버가 자동으로 OUTOFSTOCK으로 넘긴다(옵션상품은 optionCombinations).
//   - SALE       : 재판매. statusType='SALE'만 직접 세팅(재고 push 없음).
//   - SUSPENSION : 판매중지. statusType='SUSPENSION'을 직접 세팅. 재고는 건드리지
//                  않는다 — 재입고 시 재고가 그대로 남아 있어야 재판매가 즉시 된다.
//                  처분 권고(#273)의 장기품절→판매중지 경로가 이 target을 쓴다.

export type ProductStatusTarget = 'OUTOFSTOCK' | 'SALE' | 'SUSPENSION';

export interface ProductStatusUpdateResult {
  productNo: string;
  target: ProductStatusTarget;
  previousStatusType: string | null;
  isOptionProduct: boolean;
  changedTopLevelFields: string[]; // originProduct keys whose value changed (should be minimal)
  optionStockZeroed: number;       // # of option combinations set to 0 (OUTOFSTOCK path)
  stockQuantityChanged: boolean;   // top-level stockQuantity overridden (non-option OUTOFSTOCK)
  statusTypeChanged: boolean;      // statusType set directly (SALE / SUSPENSION path, #197)
  dryRun: boolean;
  applied: boolean;                // true only when a real PUT was sent
  preservedFieldCount: number;
}

export async function updateProductStatus(
  productNo: string,
  target: ProductStatusTarget,
  opts: { dryRun?: boolean } = {},
): Promise<ProductStatusUpdateResult> {
  if (!productNo) {
    throw new NaverApiError(
      '상태 변경 불가 — productNo(naverProductId)가 비어 있습니다 (미연동 상품).',
      { kind: 'HTTP_ERROR' },
    );
  }
  if (target !== 'OUTOFSTOCK' && target !== 'SALE' && target !== 'SUSPENSION') {
    throw new NaverApiError(`상태 변경 불가 — 알 수 없는 target(${target}).`, { kind: 'HTTP_ERROR' });
  }

  // 1. Read current full Naver state — never blind partial-PUT (#196).
  const current = await getProduct(productNo);
  const originProduct = current?.originProduct;
  if (!originProduct || typeof originProduct !== 'object') {
    throw new NaverApiError(
      `상태 변경 중단 — GET origin-products/${productNo} 응답에 originProduct가 없어 ` +
      '전체 페이로드를 보존할 수 없습니다 (부분 PUT 금지).',
      { kind: 'HTTP_ERROR' },
    );
  }

  const previousStatusType =
    typeof originProduct.statusType === 'string' ? originProduct.statusType : null;

  const optionInfo = originProduct?.detailAttribute?.optionInfo;
  const combos = Array.isArray(optionInfo?.optionCombinations) ? optionInfo.optionCombinations : [];
  const isOptionProduct = combos.length > 0;

  // 2. Deep-clone the full origin, then override ONLY the target fields — every
  // other field (seoInfo, images, price, detail, options) is carried through.
  const merged = JSON.parse(JSON.stringify(originProduct)) as Record<string, any>;
  let optionStockZeroed = 0;
  let stockQuantityChanged = false;
  let statusTypeChanged = false;

  if (target === 'OUTOFSTOCK') {
    if (isOptionProduct) {
      // #181: option/useStockManagement products go OOS via optionCombinations,
      // NOT top-level stockQuantity (which Naver auto-derives from the options).
      for (const c of merged.detailAttribute.optionInfo.optionCombinations) {
        if (typeof c.stockQuantity === 'number' && c.stockQuantity !== 0) {
          c.stockQuantity = 0;
          optionStockZeroed++;
        }
      }
    } else if (typeof merged.stockQuantity === 'number' && merged.stockQuantity !== 0) {
      // #197: exactly-zero for a deliberate 품절 — never an arbitrary stock value.
      merged.stockQuantity = 0;
      stockQuantityChanged = true;
    }
  } else if (target === 'SUSPENSION') {
    // 판매중지 — statusType 직접 세팅(#197/#277). 재고는 건드리지 않는다: 재입고
    // 시 재고가 보존돼 있어야 재판매(SALE)가 즉시 성립한다. 처분 권고(#273)의
    // 장기품절→판매중지 경로. previousStatusType이 이미 SUSPENSION이면 아래
    // changedTopLevelFields가 비어 no-op PUT로 남으므로 호출부가 걸러야 한다.
    if (merged.statusType !== 'SUSPENSION') {
      merged.statusType = 'SUSPENSION';
      statusTypeChanged = true;
    }
  } else {
    // 재판매 — statusType only (no stock push, #197). If the listing is OOS due to
    // zero stock, restock happens Naver-side; the app never pushes a stock number.
    if (merged.statusType !== 'SALE') {
      merged.statusType = 'SALE';
      statusTypeChanged = true;
    }
  }

  // Which top-level originProduct keys actually changed (proves "타 필드 무변경").
  const changedTopLevelFields: string[] = [];
  for (const k of Object.keys(merged)) {
    if (JSON.stringify(merged[k]) !== JSON.stringify((originProduct as Record<string, unknown>)[k])) {
      changedTopLevelFields.push(k);
    }
  }

  const result: ProductStatusUpdateResult = {
    productNo,
    target,
    previousStatusType,
    isOptionProduct,
    changedTopLevelFields,
    optionStockZeroed,
    stockQuantityChanged,
    statusTypeChanged,
    dryRun: opts.dryRun === true,
    applied: false,
    preservedFieldCount: Object.keys(merged).length,
  };

  // 3. dryRun stops before the irreversible PUT.
  if (opts.dryRun) return result;

  // 4. Full-payload PUT — full replace that preserves all fields (#196).
  const payload: Record<string, unknown> = { originProduct: merged };
  if (current.smartstoreChannelProduct) payload.smartstoreChannelProduct = current.smartstoreChannelProduct;
  await naverRequest('PUT', `/v2/products/origin-products/${productNo}`, payload);
  result.applied = true;
  return result;
}

// ── PRODUCT-LINK PL-3 — price / stock push (app -> Naver) via GET-merge full PUT ─
// Extends the PL-2 full-replace pattern (#196) to the two operator-editable
// fields. Same 3-layer safety: GET-merge (never partial-PUT), dryRun preview,
// GO gate at the route. Only the target field changes; every other field is
// carried through unchanged. #197 (updated): the app NEVER auto-pushes stock —
// updateProductStock is a MANUAL, explicit action only, and it overwrites the
// live Naver stock (the caller must warn about in-flight order decrements).

export interface ProductPriceUpdateResult {
  productNo: string;
  previousSalePrice: number | null;
  newSalePrice: number;
  changedTopLevelFields: string[];
  dryRun: boolean;
  applied: boolean;
  preservedFieldCount: number;
}

export async function updateProductPrice(
  productNo: string,
  newSalePrice: number,
  opts: { dryRun?: boolean } = {},
): Promise<ProductPriceUpdateResult> {
  if (!productNo) {
    throw new NaverApiError('가격 반영 불가 — productNo(naverProductId)가 비어 있습니다 (미연동 상품).', { kind: 'HTTP_ERROR' });
  }
  if (!Number.isFinite(newSalePrice) || newSalePrice <= 0) {
    throw new NaverApiError(`가격 반영 불가 — 유효하지 않은 판매가(${newSalePrice}).`, { kind: 'HTTP_ERROR' });
  }

  const current = await getProduct(productNo);
  const originProduct = current?.originProduct;
  if (!originProduct || typeof originProduct !== 'object') {
    throw new NaverApiError(
      `가격 반영 중단 — GET origin-products/${productNo} 응답에 originProduct가 없어 전체 페이로드를 보존할 수 없습니다 (부분 PUT 금지).`,
      { kind: 'HTTP_ERROR' },
    );
  }

  const previousSalePrice = typeof originProduct.salePrice === 'number' ? originProduct.salePrice : null;
  const merged = JSON.parse(JSON.stringify(originProduct)) as Record<string, any>;
  merged.salePrice = newSalePrice;

  const changedTopLevelFields = diffTopLevelKeys(merged, originProduct as Record<string, unknown>);
  const result: ProductPriceUpdateResult = {
    productNo, previousSalePrice, newSalePrice, changedTopLevelFields,
    dryRun: opts.dryRun === true, applied: false, preservedFieldCount: Object.keys(merged).length,
  };
  if (opts.dryRun) return result;

  const payload: Record<string, unknown> = { originProduct: merged };
  if (current.smartstoreChannelProduct) payload.smartstoreChannelProduct = current.smartstoreChannelProduct;
  await naverRequest('PUT', `/v2/products/origin-products/${productNo}`, payload);
  result.applied = true;
  return result;
}

export interface ProductStockUpdateResult {
  productNo: string;
  isOptionProduct: boolean;
  previousStock: number | null;    // top-level (non-option) or summed option stock
  newStock: number;
  optionCombosSet: number;         // # of option combinations overwritten
  stockQuantityChanged: boolean;   // top-level stockQuantity overwritten (non-option)
  changedTopLevelFields: string[];
  overwriteWarning: boolean;       // always true — a stock push overwrites live Naver stock (#197)
  dryRun: boolean;
  applied: boolean;
  preservedFieldCount: number;
}

export async function updateProductStock(
  productNo: string,
  newStock: number,
  opts: { dryRun?: boolean } = {},
): Promise<ProductStockUpdateResult> {
  if (!productNo) {
    throw new NaverApiError('재고 반영 불가 — productNo(naverProductId)가 비어 있습니다 (미연동 상품).', { kind: 'HTTP_ERROR' });
  }
  if (!Number.isInteger(newStock) || newStock < 0) {
    throw new NaverApiError(`재고 반영 불가 — 유효하지 않은 재고값(${newStock}).`, { kind: 'HTTP_ERROR' });
  }

  const current = await getProduct(productNo);
  const originProduct = current?.originProduct;
  if (!originProduct || typeof originProduct !== 'object') {
    throw new NaverApiError(
      `재고 반영 중단 — GET origin-products/${productNo} 응답에 originProduct가 없어 전체 페이로드를 보존할 수 없습니다 (부분 PUT 금지).`,
      { kind: 'HTTP_ERROR' },
    );
  }

  const optionInfo = originProduct?.detailAttribute?.optionInfo;
  const combos = Array.isArray(optionInfo?.optionCombinations) ? optionInfo.optionCombinations : [];
  const isOptionProduct = combos.length > 0;

  const merged = JSON.parse(JSON.stringify(originProduct)) as Record<string, any>;
  let optionCombosSet = 0;
  let stockQuantityChanged = false;
  let previousStock: number | null = null;

  if (isOptionProduct) {
    // #181/PL-2 동형: option products carry stock on optionCombinations, NOT the
    // top-level stockQuantity (Naver auto-derives it). A manual push sets every
    // combination to the requested value (drop-ship "set to N" intent, §1).
    previousStock = combos.reduce((s: number, c: any) => s + (typeof c.stockQuantity === 'number' ? c.stockQuantity : 0), 0);
    for (const c of merged.detailAttribute.optionInfo.optionCombinations) {
      if (c.stockQuantity !== newStock) { c.stockQuantity = newStock; optionCombosSet++; }
    }
  } else {
    previousStock = typeof merged.stockQuantity === 'number' ? merged.stockQuantity : null;
    if (merged.stockQuantity !== newStock) { merged.stockQuantity = newStock; stockQuantityChanged = true; }
  }

  const changedTopLevelFields = diffTopLevelKeys(merged, originProduct as Record<string, unknown>);
  const result: ProductStockUpdateResult = {
    productNo, isOptionProduct, previousStock, newStock, optionCombosSet, stockQuantityChanged,
    changedTopLevelFields, overwriteWarning: true,
    dryRun: opts.dryRun === true, applied: false, preservedFieldCount: Object.keys(merged).length,
  };
  if (opts.dryRun) return result;

  const payload: Record<string, unknown> = { originProduct: merged };
  if (current.smartstoreChannelProduct) payload.smartstoreChannelProduct = current.smartstoreChannelProduct;
  await naverRequest('PUT', `/v2/products/origin-products/${productNo}`, payload);
  result.applied = true;
  return result;
}

// Which top-level keys of `merged` differ from `original` (proves "타 필드 무변경").
function diffTopLevelKeys(merged: Record<string, unknown>, original: Record<string, unknown>): string[] {
  const changed: string[] = [];
  for (const k of Object.keys(merged)) {
    if (JSON.stringify(merged[k]) !== JSON.stringify(original[k])) changed.push(k);
  }
  return changed;
}
