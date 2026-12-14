'use client';
// D1 Phase 3 — photo garden (board v15 Main15). Positions are the board's
// percentages, computed from docs/design/d1-reference/garden-layout.json on a
// 1260x860 stage; everything inside scales with cqw. Badges show existing
// counts only (dashboard stats + price review summary); zero hides the badge.

import Link from 'next/link';
import useSWR from 'swr';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { useTodayQueue } from '@/components/dashboard/useTodayQueue';
import strings from './garden-scene.strings.ko.json';
import { useGardenQuote } from '@/lib/garden/useGardenQuote';

type ObjKey = keyof typeof strings.garden.objects;

interface Placed {
  key: ObjKey;
  img?: string;
  left: number;
  top: number;
  width: number;
  height?: number;
  rot?: number;
}

// Board v15 placement (percent of the stage).
const OBJECTS: Placed[] = [
  // P4.6 #4: the new gate wall stands taller; cart moved up-left (3.2, 3.2)
  // and bed up (1.2) so neither piece nor its name tag sits under the wall.
  { key: 'willow', img: 'g_willow', left: 8.69, top: 9.348, width: 16.27, rot: -4 },
  { key: 'tub', img: 'g_tub', left: 22.143, top: 24.035, width: 14.444, rot: -2 },
  { key: 'house', img: 'g_house', left: 55.04, top: 12.343, width: 18.492, rot: 3 },
  { key: 'care', img: 'g_care', left: 70.635, top: 25.818, width: 15.556, rot: 4 },
  { key: 'fountain', img: 'g_fountain', left: 39.563, top: 28.208, width: 16.746, rot: 2 },
  { key: 'hive', img: 'g_hive', left: 11.349, top: 51.472, width: 10, rot: 5 },
  { key: 'cart', img: 'g_cart', left: 20.213, top: 50.638, width: 12.063, rot: 6 },
  { key: 'bed', img: 'g_bed', left: 60, top: 56.311, width: 13.651, rot: -4 },
  { key: 'barn', img: 'g_barn', left: 75.556, top: 47.264, width: 12.54, rot: 1 },
];
// Hotspots drawn over the gate wall image.
const HOTSPOTS: Placed[] = [
  { key: 'gate', left: 44.063, top: 66.362, width: 9.905, height: 19.917 },
  { key: 'letters', left: 63.667, top: 75.455, width: 5.365, height: 10.824 },
];

interface PriceSummary {
  success?: boolean;
  counts?: { total?: number };
}
const fetcher = (url: string): Promise<PriceSummary> => fetch(url).then((r) => r.json());

const G = strings.garden;

function GardenObject({ o, badge }: { o: Placed; badge: number }) {
  const t = G.objects[o.key];
  const style: React.CSSProperties & Record<'--r', string> = {
    left: `${o.left}%`,
    top: `${o.top}%`,
    width: `${o.width}%`,
    height: o.height ? `${o.height}%` : undefined,
    '--r': `${o.rot ?? 0}deg`,
  };
  return (
    <Link
      href={t.href}
      className={`gd-obj${o.img ? '' : ' gd-obj--hot'}`}
      style={style}
      aria-label={`${t.ko} ${G.openSuffix}${badge > 0 ? ` · ${badge}` : ''}`}
    >
      {o.img && (
        <span className="gd-obj__pc">
          <img src={`/garden/d1/${o.img}.webp`} alt="" draggable={false} />
          {badge > 0 && <span className="gd-obj__bd">{badge > 999 ? '999+' : badge}</span>}
        </span>
      )}
      <span className="gd-obj__lbl">{t.en}</span>
      <span className="gd-obj__tg" aria-hidden="true">
        <b>{t.en}</b>
        <em>
          {t.ko}
          {badge > 0 && <i>{badge.toLocaleString('ko-KR')}</i>}
        </em>
      </span>
    </Link>
  );
}

export default function GardenScene() {
  const { data: stats } = useDashboardStats({ period: 'all' });
  const { data: price } = useSWR<PriceSummary>('/api/products/price-review?summary=1', fetcher, {
    refreshInterval: 300_000,
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
    keepPreviousData: true,
  });
  const { items } = useTodayQueue();

  const badges: Partial<Record<ObjKey, number>> = {
    care: stats?.dispositionPending ?? stats?.outOfStockProducts ?? 0,
    hive: stats?.draftProducts ?? 0,
    cart: stats?.sourcingCount ?? 0,
    bed: price?.success ? price.counts?.total ?? 0 : 0,
  };
  const todayCount = items.length;
  // QUOTE-ROTATION: arch quote by KST date; special lines (P4.5, table order)
  // only once stats loaded.
  const arcQuote = useGardenQuote({
    todayCount: stats ? todayCount : undefined,
    ordersToShip: stats?.ordersToShip,
    milestone: stats?.gardenSignals?.milestoneToday === true,
    firstOrderToday: stats?.gardenSignals?.firstOrderToday,
    allShippedToday: stats?.gardenSignals?.allShippedToday,
    dispositionZero: stats?.gardenSignals?.dispositionZero,
    savedBySubstituteToday: stats?.gardenSignals?.savedBySubstituteToday,
    weekAhead: stats?.gardenSignals?.weekRevenue?.ahead,
  });

  return (
    <div className="gd-garden" role="group" aria-label={G.aria}>
      <svg className="gd-garden__arc" viewBox="-30 -70 1260 860" aria-hidden="true">
        <defs>
          <path id="gd-arc" d="M-220 392 A820 452 0 0 1 1420 392" />
        </defs>
        <text fontFamily="Playfair Display, serif" fontStyle="italic" fontSize="64" fill="#E62310">
          <textPath href="#gd-arc" startOffset="50%" textAnchor="middle">{arcQuote}</textPath>
        </text>
      </svg>
      <img className="gd-garden__ground" src="/garden/d1/g_ground15.webp" alt="" style={{ left: '0%', top: '13.837%', width: '100%' }} />
      {OBJECTS.map((o) => (
        <GardenObject key={o.key} o={o} badge={badges[o.key] ?? 0} />
      ))}
      <img className="gd-garden__gate" src="/garden/d1/g_gatewall13.webp" alt="" style={{ left: '29.206%', top: '64.63%', width: '41.27%' }} />
      {HOTSPOTS.map((o) => (
        <GardenObject key={o.key} o={o} badge={0} />
      ))}
      <a
        className="gd-kkotti"
        href="#todo"
        aria-label={todayCount > 0 ? `${G.kkottiAria} · ${todayCount}` : G.kkottiAria}
        style={{ left: '37.937%', top: '11.628%', width: '12.54%', '--r': '-5deg' } as React.CSSProperties}
      >
        <img src="/garden/d1/symbol-color.svg" alt="" draggable={false} />
        <span className="gd-kkotti__bub">
          {G.kkottiBubble}
          {todayCount > 0 && <b>{todayCount}</b>}
        </span>
      </a>
      <img className="gd-garden__deco" src="/garden/d1/g_flamingo.webp" alt="" style={{ left: '88.492%', top: '41.981%', width: '8.73%' }} />
      <div className="gd-satin" style={{ left: '79.206%', top: '76.512%', width: '16.984%' }} aria-hidden="true">
        <img src="/garden/d1/g_satin.webp" alt="" />
        <span className="gd-hw">{G.satin}</span>
      </div>
    </div>
  );
}
