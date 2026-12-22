// src/lib/auth/throttle.ts
// Wrong-password limit (D-LOGIN): 5 tries, then a 15 minute pause, per caller
// address. Counted in the login_throttle table so every server instance sees
// the same number; if the database is out (or the table not applied yet) the
// count stays in this instance's memory and login keeps working.
import { prisma } from '@/lib/prisma';

export const MAX_FAILS = 5;
export const PAUSE_SEC = 15 * 60;

export interface Attempt {
  allowed: boolean;
  /** This is the last try: if it is wrong the pause starts. */
  last: boolean;
  retryAfterSec: number;
}

const memory = new Map<string, { fails: number; at: number }>();

export function judge(fails: number, sinceMs: number, now = Date.now()): Attempt {
  return {
    allowed: fails <= MAX_FAILS,
    last: fails === MAX_FAILS,
    retryAfterSec: Math.max(1, Math.ceil((sinceMs + PAUSE_SEC * 1000 - now) / 1000)),
  };
}

export function takeFromMemory(key: string, now = Date.now()): Attempt {
  const row = memory.get(key);
  const stale = !row || now - row.at >= PAUSE_SEC * 1000;
  const fails = stale ? 1 : row.fails + 1;
  // Tries made during the pause do not push it further.
  const at = !stale && row.fails >= MAX_FAILS ? row.at : now;
  memory.set(key, { fails, at });
  return judge(fails, at, now);
}

export async function throttleKey(headers: Headers, secret: string): Promise<string> {
  // On Vercel these headers are set by the platform, not by the caller.
  const ip = headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0].trim() || 'local';
  const data = new TextEncoder().encode(`${secret}:ip:${ip}`);
  return Buffer.from(await crypto.subtle.digest('SHA-256', data)).toString('base64url');
}

/** Count one try (before the password is checked). */
export async function takeAttempt(key: string): Promise<Attempt> {
  try {
    const rows = await prisma.$queryRaw<{ fails: number; updated_at: Date }[]>`
      INSERT INTO login_throttle AS t (key, fails, updated_at) VALUES (${key}, 1, now())
      ON CONFLICT (key) DO UPDATE SET
        fails = CASE WHEN t.updated_at <= now() - make_interval(secs => ${PAUSE_SEC}::int) THEN 1 ELSE t.fails + 1 END,
        updated_at = CASE WHEN t.fails >= ${MAX_FAILS}::int AND t.updated_at > now() - make_interval(secs => ${PAUSE_SEC}::int) THEN t.updated_at ELSE now() END
      RETURNING fails, updated_at`;
    return judge(rows[0].fails, rows[0].updated_at.getTime());
  } catch {
    return takeFromMemory(key);
  }
}

export async function clearAttempts(key: string): Promise<void> {
  memory.delete(key);
  try {
    await prisma.$executeRaw`DELETE FROM login_throttle WHERE key = ${key}`;
  } catch {
    /* memory-only mode */
  }
}
