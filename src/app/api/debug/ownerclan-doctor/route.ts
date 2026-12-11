// /api/debug/ownerclan-doctor — read-only OwnerClan connectivity diagnosis (N, 2026-12-12)
//
// Why: prod (Vercel) read every OwnerClan key as unknown while the same code
// and DB credentials worked locally. This reports, step by step: server region
// and outbound IP, encryption-key presence, credential decrypt result, auth
// HTTP status/body excerpt/timing, and one item lookup.
// Never outputs the password, the token, or CREDENTIAL_ENCRYPTION_KEY.
//
// Usage:
//   curl http://localhost:3000/api/debug/ownerclan-doctor
//   curl "https://kkotium-garden.vercel.app/api/debug/ownerclan-doctor?secret=<CRON_SECRET>[&key=<OwnerClan item key>]"
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { diagnoseOwnerClan } from '@/lib/sources/ownerclan-adapter';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 45;

const toKST = (d: Date) => new Date(d.getTime() + 9 * 3_600_000).toISOString().replace('Z', '+09:00');

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const host = request.headers.get('host') ?? '';
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  if (!isLocal && process.env.CRON_SECRET && url.searchParams.get('secret') !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const started = Date.now();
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

  const diagnosis = await diagnoseOwnerClan(sampleKey);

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
