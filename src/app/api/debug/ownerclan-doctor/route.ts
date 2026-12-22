// /api/debug/ownerclan-doctor — read-only OwnerClan connectivity diagnosis (N, 2026-12-12)
//
// Why: prod (Vercel) read every OwnerClan key as unknown while the same code
// and DB credentials worked locally. This reports, step by step: server region
// and outbound IP, encryption-key presence, credential decrypt result, auth
// HTTP status/body excerpt/timing, and one item lookup.
// N3 (2026-12-12): &search=<keyword> also runs one allItems keyword search,
// directly with the fresh token and through the adapter (substitute path).
// Never outputs the password, the token, or CREDENTIAL_ENCRYPTION_KEY.
//
// Usage:
//   curl http://localhost:3000/api/debug/ownerclan-doctor
//   curl "https://kkotium-garden.vercel.app/api/debug/ownerclan-doctor?secret=<CRON_SECRET>[&key=<OwnerClan item key>][&search=<keyword>]"
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { diagnoseOwnerClan, probeOwnerClan } from '@/lib/sources/ownerclan-adapter';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// auth 15s + item 15s + search (direct 30s + adapter up to 2x30s with the 401 retry)
export const maxDuration = 240;

const toKST = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().replace('Z', '+09:00');

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const host = request.headers.get('host') ?? '';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  // Preview deployments are behind Vercel Authentication; this route only reads.
  const isPreview = process.env.VERCEL_ENV === 'preview';
  const given = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? url.searchParams.get('secret');
  if (!isLocal && !isPreview && process.env.CRON_SECRET && given !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const started = Date.now();

  // ?probe=1 : step timings of the cron read paths (up to 3 min).
  if (url.searchParams.get('probe')) {
    const rows = await prisma.product.findMany({
      where: { supplier_platform_code: 'OWC', supplier_product_code: { not: null } },
      select: { supplier_product_code: true },
      take: 20,
    });
    const keys = rows.map((r) => r.supplier_product_code as string);
    if (keys.length === 0) return NextResponse.json({ error: 'No OwnerClan product to probe' }, { status: 404 });
    const steps = await probeOwnerClan(keys);
    return NextResponse.json({ checkedAt: toKST(new Date()), region: process.env.VERCEL_REGION ?? 'local', env: process.env.VERCEL_ENV ?? 'development', steps, totalMs: Date.now() - started });
  }
  const keyHex = process.env.CREDENTIAL_ENCRYPTION_KEY;

  // Outbound IP: decides whether an OwnerClan IP allowlist could be the cause.
  let egressIp: string | null = null;
  try {
    const r = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(4_000), cache: 'no-store' });
    egressIp = ((await r.json()) as { ip?: string }).ip ?? null;
  } catch {
    egressIp = null;
  }

  let sampleKey = url.searchParams.get('key');
  if (!sampleKey) {
    const p = await prisma.product.findFirst({
      where: { supplier_platform_code: 'OWC', supplier_product_code: { not: null } },
      select: { supplier_product_code: true },
      orderBy: { updatedAt: 'desc' },
    });
    sampleKey = p?.supplier_product_code ?? null;
  }

  const searchKeyword = url.searchParams.get('search')?.trim().slice(0, 50) || null;
  const diagnosis = await diagnoseOwnerClan(sampleKey, searchKeyword);

  const report: string[] = [];
  if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) report.push('RED: CREDENTIAL_ENCRYPTION_KEY missing or not 64 hex chars');
  if (!diagnosis.credentials.configured) report.push('RED: OwnerClan ID/password not stored (platforms row OWC)');
  else if (diagnosis.credentials.decrypt === 'failed') report.push('RED: stored password cannot be decrypted here -> encryption key differs from the one used to save it');
  if (diagnosis.auth.attempted) {
    if (diagnosis.auth.error) report.push(`RED: auth request failed (${diagnosis.auth.error})`);
    else if (diagnosis.auth.httpStatus && diagnosis.auth.httpStatus >= 400) report.push(`RED: auth HTTP ${diagnosis.auth.httpStatus} -> check bodyExcerpt (IP allowlist / wrong password / blocked account)`);
    else if (!diagnosis.auth.tokenShapeOk) report.push('RED: auth OK but no token in the response');
    else report.push(`GREEN: auth OK in ${diagnosis.auth.ms}ms`);
  }
  if (diagnosis.query.attempted) {
    if (diagnosis.query.item) report.push(`GREEN: item ${diagnosis.query.item.key} -> ${diagnosis.query.item.status}, qty ${diagnosis.query.item.qty} (${diagnosis.query.ms}ms)`);
    else report.push(`RED: item lookup returned nothing (HTTP ${diagnosis.query.httpStatus ?? '-'}${diagnosis.query.error ? `, ${diagnosis.query.error}` : ''})`);
  } else if (diagnosis.auth.tokenShapeOk && !sampleKey) {
    report.push('YELLOW: no OwnerClan product to test with (pass ?key=)');
  }

  const sr = diagnosis.search;
  if (sr) {
    const d = sr.direct;
    if (d.httpStatus === 200 && d.edges !== null) report.push(`GREEN: search "${sr.keyword}" direct -> ${d.edges} items (${d.ms}ms, url ${d.urlLength})`);
    else report.push(`RED: search "${sr.keyword}" direct -> HTTP ${d.httpStatus ?? '-'} (${d.ms ?? '-'}ms, url ${d.urlLength})${d.error ? ` ${d.error}` : ''}${d.bodyExcerpt ? ` body: ${d.bodyExcerpt}` : ''}`);
    if (sr.adapter.error) report.push(`RED: search via adapter failed (${sr.adapter.ms}ms): ${sr.adapter.error}`);
    else report.push(`GREEN: search via adapter -> ${sr.adapter.count} items (${sr.adapter.ms}ms)`);
  }

  return NextResponse.json({
    checkedAt: toKST(new Date()),
    server: {
      region: process.env.VERCEL_REGION ?? 'local',
      env: process.env.VERCEL_ENV ?? 'development',
      egressIp,
      encryptionKeyPresent: !!keyHex,
      encryptionKeyFormatOk: !!keyHex && /^[0-9a-fA-F]{64}$/.test(keyHex),
    },
    ...diagnosis,
    report,
    totalMs: Date.now() - started,
  });
}
