'use client';
// D1 Phase 3 — start button, status strip and the desk (board v15 Main15).
// Data is read from the same sources the old dashboard widgets used:
//   five      : useTodayQueue (TodayQueue rule, same links)
//   ledger    : KpiStrip sources (metrics-timeseries, dashboard stats)
//               + pipeline counts the old PipelineCard showed
//   price     : /api/products/price-review (same endpoint as its page)
//   drawer    : the old quick actions and dedicated page links
// No new judgement, no write.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { useTodayQueue } from '@/components/dashboard/useTodayQueue';
import queueStrings from '@/components/dashboard/TodayQueue.strings.ko.json';
import kpiStrings from '@/components/dashboard/KpiStrip.strings.ko.json';
import type { PriceReviewItem } from '@/lib/products/price-review';
import strings from './garden-scene.strings.ko.json';
import { START_PATH } from '@/components/garden-shell/hand-paths';

const D = strings.desk;

// Single-stroke hand ellipse (one path, no double line) — handoff section 2 item 5.

function Doodle({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" style={{ transform: 'rotate(-8deg)' }} aria-hidden="true">
      <g fill="none" stroke="var(--gd-red)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 17c-2-6-9-8-10-3s5 6 10 3c-6 1-11 6-7 9s7-3 7-9c1 6 5 11 8 8s-2-8-8-8c6-1 11-5 8-8s-8 2-8 8z" />
        <circle cx="20" cy="17.5" r="2.2" />
      </g>
    </svg>
  );
}

export function StartButton() {
  const { items } = useTodayQueue();
  const n = items.length;
  return (
    <div className="gd-start">
      <a href="#todo" className="gd-start__btn">
        <svg viewBox="0 0 320 88" aria-hidden="true">
          <path className="gd-start__f" d={START_PATH} />
        </svg>
        <span className="gd-hw gd-start__hw">{strings.start.hand}</span>
        <span className="gd-start__ko">{n > 0 ? strings.start.ko.replace('{count}', String(n)) : strings.start.koZero}</span>
      </a>
    </div>
  );
}

export function GardenStrip() {
  const { data: stats } = useDashboardStats({ period: 'all' });
  // The date depends on the viewer's clock and time zone (the server runs in
  // UTC), so it is filled in after mount; the first render stays fixed.
  const [today, setToday] = useState('');
  useEffect(() => {
    setToday(new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }));
  }, []);
  const naverDown = stats?.naverOrderStatus !== undefined && stats.naverOrderStatus !== 'ok';
  const counts = strings.strip.counts
    .replace('{oos}', String(stats?.dispositionPending ?? stats?.outOfStockProducts ?? 0))
    .replace('{draft}', String(stats?.draftProducts ?? 0))
    .replace('{ship}', String(stats?.ordersToShip ?? 0))
    .replace('{claim}', String(stats?.ordersClaim ?? 0));
  return (
    <div className="gd-strip">
      <span>{today || kpiStrings.empty}</span>
      <span>{stats ? counts : kpiStrings.empty}</span>
      <span>{stats ? (naverDown ? strings.strip.naverDown : strings.strip.naverOk) : kpiStrings.empty}</span>
    </div>
  );
}

// ── Five ────────────────────────────────────────────────────────────────────
function FiveSheet() {
  const { allItems, total } = useTodayQueue();
  return (
    <section className="gd-sheet gd-desk__c7" aria-label={D.five.title}>
      <div className="gd-card-h">
        <h3>{D.five.title}</h3>
        <span className="gd-sub">{D.five.sub}</span>
      </div>
      {allItems.map((it, i) => (
        <Link key={it.key} href={it.href} className={`gd-row${it.count === 0 ? ' is-zero' : ''}`}>
          <span className="gd-row__no gd-mono">{i + 1}.</span>
          <span className="gd-row__tx">
            <b>{it.label}</b>
            <span className="gd-sub">{it.hint}</span>
          </span>
          <span className="gd-row__n gd-mono">{it.count.toLocaleString('ko-KR')}</span>
          <span className="gd-btn gd-row__btn">{D.five.cta[it.key]}</span>
        </Link>
      ))}
      {total === 0 && (
        <div className="gd-five__empty">
          <b>{queueStrings.empty.title}</b>
          <span className="gd-sub">{queueStrings.empty.body}</span>
          <Link href="/crawl" className="gd-btn">{queueStrings.empty.cta}</Link>
        </div>
      )}
    </section>
  );
}

// ── Ledger (stamp + lace) ───────────────────────────────────────────────────
interface TimeseriesPoint { date: string; revenue: number; orderCount: number }
interface TimeseriesResponse { success?: boolean; series?: TimeseriesPoint[] }
const tsFetcher = (url: string): Promise<TimeseriesResponse> => fetch(url).then((r) => r.json());
const fmtWon = (n: number): string => (n >= 10000 ? `${(n / 10000).toFixed(1)}만원` : `${n.toLocaleString()}원`);

function Ledger() {
  const { data: stats, isLoading } = useDashboardStats({ period: 'all' });
  // Same key and options as KpiStrip, so this is a shared SWR cache entry.
  const { data: ts } = useSWR<TimeseriesResponse>('/api/dashboard/metrics-timeseries?days=14', tsFetcher, {
    refreshInterval: 60_000,
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
    keepPreviousData: true,
  });
  const series = ts?.success ? ts.series ?? [] : [];
  const today = series.length ? series[series.length - 1] : null;
  const naverDown = stats?.naverOrderStatus !== undefined && stats.naverOrderStatus !== 'ok';
  const settlement = stats?.todayPaidAmount ?? 0;
  const oos = stats?.dispositionPending ?? stats?.outOfStockProducts ?? 0;
  const empty = kpiStrings.empty;
  const K = D.ledger.kpi;

  const kpis = [
    { key: 'revenue', ...K.revenue, value: today ? fmtWon(today.revenue) : empty, down: false },
    { key: 'orders', ...K.orders, value: today ? `${today.orderCount}${kpiStrings.unit.count}` : empty, down: false },
    {
      key: 'settlement', ...K.settlement,
      value: isLoading ? empty : naverDown ? empty : settlement > 0 ? fmtWon(settlement) : empty,
      down: !isLoading && naverDown,
    },
    { key: 'oos', ...K.oos, value: isLoading ? empty : `${oos}${kpiStrings.unit.count}`, down: false },
  ];
  // P4.4 #7: the six Main15 status lines from summary.gardenLedger. null = that
  // count failed to load and shows the empty mark instead of a zero.
  const R = D.ledger.rows;
  const GL = stats?.gardenLedger;
  const rows: { key: string; label: string; n: number | null | undefined; href: string }[] = [
    { key: 'supplierOut', label: R.supplierOut, n: GL?.supplierOut, href: '/products/out-of-stock' },
    { key: 'saleEnded', label: R.saleEnded, n: GL?.saleEnded, href: '/products/out-of-stock' },
    { key: 'closedSource', label: R.closedSource, n: GL?.closedSource, href: '/products/out-of-stock' },
    { key: 'optionPartial', label: R.optionPartial, n: GL?.optionPartial, href: '/products/out-of-stock' },
    { key: 'backupSupplier', label: R.backupSupplier, n: GL?.backupSupplier, href: '/products' },
    { key: 'tidySuggest', label: R.tidySuggest, n: GL?.tidySuggest, href: '/crawl' },
  ];

  return (
    <section className="gd-ledger gd-desk__c5" aria-label={D.ledger.title}>
      <img className="gd-ledger__lace" src="/garden/d1/g_lace.webp" alt="" />
      <div className="gd-stamp">
        <div className="gd-stamp__in">
          <div className="gd-stamp__h gd-script">{D.ledger.title}</div>
          <div className="gd-kpi">
            {kpis.map((k) => (
              <div key={k.key}>
                <span className="gd-eyebrow">{k.en}</span>
                <b className="gd-mono">{k.down ? kpiStrings.naverDown : k.value}</b>
                <span className="gd-kpi__ko">{k.ko}</span>
              </div>
            ))}
          </div>
          <div className="gd-st-rows">
            {rows.map((r) => (
              <Link key={r.key} href={r.href} className="gd-lr">
                <span>{r.label}</span>
                <span className="gd-mono">{typeof r.n === 'number' ? r.n.toLocaleString('ko-KR') : empty}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ── Price check ─────────────────────────────────────────────────────────────
interface PriceResponse {
  success?: boolean;
  counts?: { total?: number; warn?: number; suggest?: number };
  items?: PriceReviewItem[];
}
const priceFetcher = (url: string): Promise<PriceResponse> => fetch(url).then((r) => r.json());

function PriceCheck() {
  const { data } = useSWR<PriceResponse>('/api/products/price-review', priceFetcher, {
    refreshInterval: 300_000,
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
    keepPreviousData: true,
  });
  const P = D.price;
  const items = data?.success ? (data.items ?? []).slice(0, 4) : [];
  const won = (n: number) => n.toLocaleString('ko-KR');
  return (
    <section className="gd-scissor gd-price gd-desk__c7" aria-label={P.hand}>
      <div className="gd-price__h">
        <div>
          <div className="gd-hw gd-price__hand">{P.hand}</div>
          <span className="gd-sub">
            {P.sub.replace('{warn}', String(data?.counts?.warn ?? 0)).replace('{suggest}', String(data?.counts?.suggest ?? 0))}
          </span>
        </div>
        <Link href="/products/price-review" className="gd-btn gd-btn--hand">{P.viewAll}</Link>
      </div>
      <div className="gd-prh gd-mono">
        {P.cols.map((c) => <span key={c}>{c}</span>)}
      </div>
      {items.length === 0 ? (
        <p className="gd-sub gd-price__empty">{data?.success ? P.empty : kpiStrings.empty}</p>
      ) : (
        items.map((it) => (
          <Link key={it.id} href="/products/price-review" className="gd-pr">
            <span className="gd-pr__nm">{it.name}</span>
            <span className="gd-mono">{won(it.salePrice)}</span>
            <span className={`gd-mono${it.level === 'warn' ? ' is-red' : ''}`}>{it.marginPct}%</span>
            <span className="gd-mono">{it.fitPrice > 0 ? won(it.fitPrice) : kpiStrings.empty}</span>
          </Link>
        ))
      )}
      <p className="gd-sub gd-price__foot">{P.foot}</p>
    </section>
  );
}

// ── Drawers (Mac window) ────────────────────────────────────────────────────
function Folder({ n, red, id }: { n?: number; red: boolean; id: string }) {
  return (
    <svg width="84" height="68" viewBox="0 0 96 78" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={red ? '#F25A43' : '#FFD3E8'} />
          <stop offset="1" stopColor={red ? '#E62310' : '#FFB3D6'} />
        </linearGradient>
      </defs>
      <path d="M6 10a6 6 0 0 1 6-6h22l7 7h43a6 6 0 0 1 6 6v6H6z" fill={red ? '#D41C0B' : '#F08DB9'} />
      <rect x="4" y="18" width="88" height="56" rx="7" fill={`url(#${id})`} />
      <path d="M11 21h74" stroke="#fff" strokeOpacity=".55" strokeWidth="1.2" />
      {n !== undefined && (
        <text x="48" y="54" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="16" fill={red ? '#FFFFFF' : '#6B1F35'}>
          {n > 999 ? '999+' : n}
        </text>
      )}
    </svg>
  );
}

function Drawers() {
  const { data: stats } = useDashboardStats({ period: 'all' });
  const [tab, setTab] = useState<'quick' | 'pages'>('quick');
  // Mac folder rule (P4.4 #5): first click selects (red name tag, darker
  // folder), second click opens. Keyboard Enter opens at once. Esc or a click
  // outside clears the selection.
  const [sel, setSel] = useState<string | null>(null);
  const foldsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sel) return;
    const onDown = (e: PointerEvent) => {
      if (!foldsRef.current?.contains(e.target as Node)) setSel(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSel(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [sel]);
  const W = D.drawer;
  const counts: Record<string, number | undefined> = {
    orders: stats ? stats.ordersToShip ?? 0 : undefined,
    crawl: stats ? stats.sourcingCount ?? 0 : undefined,
  };
  const list = tab === 'quick' ? W.quick : W.pages;
  return (
    <section className="gd-win gd-desk__c5" aria-label={W.title}>
      <div className="gd-win__bar">
        <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
        <span className="gd-win__title">{W.title}</span>
      </div>
      <div className="gd-seg" role="tablist">
        {(['quick', 'pages'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'is-on' : ''}
            onClick={() => { setTab(k); setSel(null); }}
          >
            {W.tabs[k]} {(k === 'quick' ? W.quick : W.pages).length}
          </button>
        ))}
        <span className="gd-seg__rt">{W.right}</span>
      </div>
      <div className="gd-folds" role="tabpanel" ref={foldsRef}>
        {list.map((f, i) => (
          <Link
            key={f.key}
            href={f.href}
            className={`gd-fold${sel === f.key ? ' is-sel' : ''}`}
            onClick={(e) => {
              if (e.detail === 0 || sel === f.key) return;
              e.preventDefault();
              setSel(f.key);
            }}
          >
            <Folder n={counts[f.key]} red={i === 0} id={`gd-fold-${tab}-${i}`} />
            <span className="gd-fold__name">{f.label}</span>
          </Link>
        ))}
      </div>
      <div className="gd-win__foot">{W.foot}</div>
    </section>
  );
}

export default function GardenDesk({ onRefresh, refreshing }: { onRefresh: () => void; refreshing: boolean }) {
  return (
    <div className="gd-desk" id="todo">
      <div className="gd-desk__h">
        <div>
          <div className="gd-hw gd-desk__hand">{D.hand} <Doodle size={28} /></div>
          <h2>{D.title}</h2>
          <span className="gd-sub">{D.sub}</span>
        </div>
        <button type="button" className="gd-desk__refresh" onClick={onRefresh} disabled={refreshing} aria-label={D.refresh}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={refreshing ? 'animate-spin' : ''}>
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
        </button>
        <div className="gd-note" aria-hidden="true">
          <span className="gd-note__tape" />
          <div className="gd-note__lines">
            {D.note.map((l) => <span key={l} className="gd-hw">{l}</span>)}
            <span className="gd-hw gd-note__sign">{D.noteSign}</span>
          </div>
        </div>
      </div>
      <div className="gd-desk__grid">
        <FiveSheet />
        <Ledger />
        <PriceCheck />
        <Drawers />
      </div>
    </div>
  );
}
