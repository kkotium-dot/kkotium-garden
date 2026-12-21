// src/app/api/store-images/image/route.ts
// Store image maker v1 — GET only. Streams one product image from the same
// origin so a canvas can draw it and still be saved as PNG (a cross-origin
// image would taint the canvas). https only, no private hosts, image content
// types only, 8 MB cap, 8 s timeout. No write anywhere.
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 8 * 1024 * 1024;

function blockedHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h.includes(':') || h.startsWith('[')) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('url') ?? '';
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return NextResponse.json({ success: false, error: 'bad url' }, { status: 400 });
  }
  if (u.protocol !== 'https:' || blockedHost(u.hostname)) {
    return NextResponse.json({ success: false, error: 'url not allowed' }, { status: 400 });
  }
  try {
    const res = await fetch(u.toString(), { signal: AbortSignal.timeout(8000), redirect: 'error', cache: 'no-store' });
    if (!res.ok) return NextResponse.json({ success: false, error: `upstream ${res.status}` }, { status: 502 });
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return NextResponse.json({ success: false, error: 'not an image' }, { status: 415 });
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return NextResponse.json({ success: false, error: 'too large' }, { status: 413 });
    return new NextResponse(buf, { headers: { 'content-type': type, 'cache-control': 'private, max-age=300' } });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
