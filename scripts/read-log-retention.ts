// scripts/read-log-retention.ts
// ============================================================================
// LOG-RETENTION (2026-12-14) — READ ONLY. For the three tables that grow on
// every cron run it prints: total size on disk (table + indexes + toast), row
// count, oldest / newest timestamp, and how many rows are older than 30 / 90 /
// 180 / 365 days, so a retention period can be chosen. product_events is also
// broken down by type, because some types are not logs (store description
// HTML copy, deletion audit) and must not be dropped by age.
//
// Existing cleanup: cron/weekly already deletes cron_invocation_log rows older
// than 90 days. Nothing is deleted here: SELECT only.
//
// Usage:
//   npx tsx scripts/read-log-retention.ts
// ============================================================================
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.env.ENV_DIR || process.cwd(), true);

const TABLES: { table: string; col: string }[] = [
  { table: 'cron_invocation_log', col: 'received_at' },
  { table: 'product_events', col: 'created_at' },
  { table: 'inventory_snapshots', col: 'polled_at' },
];

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '-' : String(v).slice(0, 10));

async function main() {
  const { prisma } = await import('../src/lib/prisma');
  console.log('[read-log-retention] READ ONLY');
  const db = (await prisma.$queryRawUnsafe<Row[]>(`SELECT pg_size_pretty(pg_database_size(current_database())) AS size`))[0];
  console.log(`DB 전체 크기: ${db.size}\n`);
  console.log('테이블\t크기\t행 수\t가장 오래된\t가장 최근\t>30일\t>90일\t>180일\t>365일');
  for (const { table, col } of TABLES) {
    const r = (await prisma.$queryRawUnsafe<Row[]>(`
      SELECT pg_size_pretty(pg_total_relation_size('${table}')) AS size,
             count(*) AS n, min(${col}) AS oldest, max(${col}) AS newest,
             count(*) FILTER (WHERE ${col} < now() - interval '30 days')  AS d30,
             count(*) FILTER (WHERE ${col} < now() - interval '90 days')  AS d90,
             count(*) FILTER (WHERE ${col} < now() - interval '180 days') AS d180,
             count(*) FILTER (WHERE ${col} < now() - interval '365 days') AS d365
      FROM ${table}`))[0];
    console.log([table, r.size, num(r.n), day(r.oldest), day(r.newest), num(r.d30), num(r.d90), num(r.d180), num(r.d365)].join('\t'));
  }

  console.log('\nproduct_events 유형별');
  console.log('유형\t행 수\t>90일\t평균 글자 수\t가장 오래된');
  const types = await prisma.$queryRawUnsafe<Row[]>(`
    SELECT type, count(*) AS n,
           count(*) FILTER (WHERE created_at < now() - interval '90 days') AS d90,
           round(avg(coalesce(length(old_value), 0) + coalesce(length(new_value), 0) + coalesce(length(note), 0))) AS avg_len,
           min(created_at) AS oldest
    FROM product_events GROUP BY type ORDER BY count(*) DESC`);
  for (const t of types) console.log([t.type, num(t.n), num(t.d90), num(t.avg_len), day(t.oldest)].join('\t'));

  console.log('\ninventory_snapshots 상품당 하루 행 수(최근 7일)');
  const snap = (await prisma.$queryRawUnsafe<Row[]>(`
    SELECT count(*) AS n, count(DISTINCT product_id) AS products,
           count(DISTINCT polled_at::date) AS days
    FROM inventory_snapshots WHERE polled_at >= now() - interval '7 days'`))[0];
  const perDay = num(snap.days) ? num(snap.n) / num(snap.days) : 0;
  console.log(`최근 7일 ${num(snap.n)}행 · 상품 ${num(snap.products)}개 · 하루 평균 ${Math.round(perDay)}행`);

  const cron = await prisma.$queryRawUnsafe<Row[]>(`
    SELECT path, count(*) AS n FROM cron_invocation_log GROUP BY path ORDER BY count(*) DESC`);
  console.log('\ncron_invocation_log 경로별');
  for (const c of cron) console.log(`${c.path}\t${num(c.n)}`);

  await prisma.$disconnect();
  console.log('\n읽기 전용: 아무것도 지우지 않았습니다.');
}

main().catch((e) => {
  console.error('[read-log-retention] 실패:', e instanceof Error ? e.message : e);
  process.exit(1);
});
