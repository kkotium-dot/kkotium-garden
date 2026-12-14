// scripts/backup-log-retention.ts
// ============================================================================
// LOG-RETENTION backup (2026-12-14) — exports the rows a retention delete
// would remove, BEFORE any delete. This script never deletes: the delete is
// run separately by Desktop after the owner's GO.
//
// Targets (proposal from scripts/read-log-retention.ts):
//   inventory_snapshots  polled_at   older than 180 days
//   cron_invocation_log  received_at older than 90 days (cron/weekly already
//                                    deletes these, so usually 0)
// Also counts target snapshots that are the newest snapshot of their product,
// so the delete can keep those.
//
// MODES:
//   (default)  dry-run: row counts, date range, size estimate. No file.
//   --go       write backups/log-retention-<ts>/<table>.jsonl.backup (one row
//              per line, read in batches of 2,000) + manifest.json.backup,
//              then re-count and check the file line count matches.
// Options: --snap-days 180  --cron-days 90
// Backups go to ./backups/ (*.backup is gitignored). SELECT only.
// ============================================================================
import { loadEnvConfig } from '@next/env';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '-' : String(v).slice(0, 10));

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback;
}

interface Target { table: string; col: string; days: number }

async function main() {
  const go = process.argv.includes('--go');
  const targets: Target[] = [
    { table: 'inventory_snapshots', col: 'polled_at', days: arg('--snap-days', 180) },
    { table: 'cron_invocation_log', col: 'received_at', days: arg('--cron-days', 90) },
  ];
  const { prisma } = await import('../src/lib/prisma');
  console.log(`[backup-log-retention] ${go ? 'GO: 백업 파일 작성' : 'DRY-RUN: 파일 없음'} · 삭제는 하지 않습니다`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = join(process.cwd(), 'backups', `log-retention-${stamp}`);
  const manifest: Row[] = [];
  if (go) mkdirSync(dir, { recursive: true });

  for (const t of targets) {
    const cutoff = new Date(Date.now() - t.days * 86400000);
    const r = (await prisma.$queryRawUnsafe<Row[]>(
      `SELECT count(*) AS n, min(${t.col}) AS oldest, max(${t.col}) AS newest,
              coalesce(sum(pg_column_size(x.*)), 0) AS bytes
       FROM ${t.table} x WHERE ${t.col} < $1`, cutoff))[0];
    let latestKept = 0;
    if (t.table === 'inventory_snapshots') {
      const k = (await prisma.$queryRawUnsafe<Row[]>(
        `SELECT count(*) AS n FROM (
           SELECT DISTINCT ON (product_id) id, polled_at FROM inventory_snapshots
           ORDER BY product_id, polled_at DESC) l WHERE l.polled_at < $1`, cutoff))[0];
      latestKept = num(k.n);
    }
    console.log(`\n${t.table} · ${t.days}일 초과(${day(cutoff)} 이전)`);
    console.log(`  대상 ${num(r.n)}행 · ${day(r.oldest)} ~ ${day(r.newest)} · 약 ${Math.round(num(r.bytes) / 1024)} kB`);
    if (t.table === 'inventory_snapshots') console.log(`  그중 상품별 최신 스냅샷 ${latestKept}행 (삭제 시 남길 것)`);

    if (!go || !num(r.n)) {
      manifest.push({ table: t.table, cutoff: cutoff.toISOString(), rows: num(r.n), latestKept });
      continue;
    }
    const file = join(dir, `${t.table}.jsonl.backup`);
    writeFileSync(file, '');
    let written = 0;
    let lastAt: Date | null = null;
    let lastId = '';
    for (;;) {
      const batch: Row[] = lastAt
        ? await prisma.$queryRawUnsafe<Row[]>(
            `SELECT * FROM ${t.table} WHERE ${t.col} < $1 AND (${t.col}, id::text) > ($2, $3)
             ORDER BY ${t.col}, id::text LIMIT 2000`, cutoff, lastAt, lastId)
        : await prisma.$queryRawUnsafe<Row[]>(
            `SELECT * FROM ${t.table} WHERE ${t.col} < $1 ORDER BY ${t.col}, id::text LIMIT 2000`, cutoff);
      if (!batch.length) break;
      appendFileSync(file, batch.map((b) => JSON.stringify(b)).join('\n') + '\n');
      written += batch.length;
      const last = batch[batch.length - 1];
      lastAt = last[t.col] as Date;
      lastId = String(last.id);
    }
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
    const ok = lines === written && written === num(r.n);
    console.log(`  저장 ${written}행 → ${file}${ok ? ' · 행 수 일치' : ` · 불일치(파일 ${lines}, 조회 ${num(r.n)})`}`);
    manifest.push({ table: t.table, cutoff: cutoff.toISOString(), rows: written, latestKept, file, verified: ok });
  }
  if (go) {
    writeFileSync(join(dir, 'manifest.json.backup'), JSON.stringify({ createdAt: new Date().toISOString(), targets: manifest }, null, 2));
    console.log(`\n매니페스트: ${join(dir, 'manifest.json.backup')}`);
  }
  await prisma.$disconnect();
  console.log('\n삭제하지 않았습니다. 삭제는 대표님 GO 후 Desktop이 실행합니다.');
}

main().catch((e) => {
  console.error('[backup-log-retention] 실패:', e instanceof Error ? e.message : e);
  process.exit(1);
});
