'use client';
// D1 Phase 3 — photo garden (board v15 Main15). Every position, size, tilt,
// outline flag, stacking order and visibility lives in
// src/lib/garden/garden-layout.json (percent of a 1260x860 stage; everything
// inside scales with cqw). P4.7: the white cut-out outline is no longer baked
// into the picture; an object with outline:true draws its raw/ picture with
// four CSS drop-shadows of outlineThicknessCqw. Badges show existing counts
// only (dashboard stats + price review summary); zero hides the badge.

import Link from 'next/link';
import useSWR from 'swr';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { useTodayQueue } from '@/components/dashboard/useTodayQueue';
import strings from './garden-scene.strings.ko.json';
import { useGardenQuote } from '@/lib/garden/useGardenQuote';
import layout from '@/lib/garden/garden-layout.json';

type ObjKey = keyof typeof strings.garden.objects;

interface Placed {
  key: string;
  img?: string;
  raw?: string;
  left: number;
  top: number;
  width: number;
  height?: number;
  rot?: number;
  outline?: boolean;
  clipToGrass?: boolean;
  z?: number;
  visible?: boolean;
  /** Badge side; 'left' where the right one would cover a neighbour's label. */
  badge?: string;
}

const OBJECTS = layout.objects as Placed[];
const HOTSPOTS = layout.hotspots as Placed[];
const GATE = layout.gate as Placed;
const KKOTTI = layout.kkotti as Placed;
const FLAMINGO = layout.flamingo as Placed;
const SATIN = layout.satin as Placed;
const STARS = layout.stars;

/** Picture file for a placed piece: the raw cut-out when the CSS outline is on. */
function srcOf(o: Placed): string {
  return o.outline && o.raw ? `/garden/d1/raw/${o.raw}.webp` : `/garden/d1/${o.img}.webp`;
}

function posStyle(o: Placed): React.CSSProperties & Record<'--r', string> {
  return {
    left: `${o.left}%`,
    top: `${o.top}%`,
    width: `${o.width}%`,
    height: o.height ? `${o.height}%` : undefined,
    zIndex: o.z,
    '--r': `${o.rot ?? 0}deg`,
  };
}

interface PriceSummary {
  success?: boolean;
  counts?: { total?: number };
}
const fetcher = (url: string): Promise<PriceSummary> => fetch(url).then((r) => r.json());

const G = strings.garden;

function GardenObject({ o, badge }: { o: Placed; badge: number }) {
  const t = G.objects[o.key as ObjKey];
  return (
    <Link
      href={t.href}
      className={`gd-obj${o.img ? '' : ' gd-obj--hot'}${o.outline ? ' gd-obj--ol' : ''}${o.badge === 'left' ? ' gd-obj--bdl' : ''}`}
      style={posStyle(o)}
      aria-label={`${t.ko} ${G.openSuffix}${badge > 0 ? ` · ${badge}` : ''}`}
    >
      {o.img && (
        <span className="gd-obj__pc">
          <img src={srcOf(o)} alt="" draggable={false} />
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

function Sky() {
  const sun = layout.sun;
  const moon = layout.moon;
  return (
    <div className="gd-sky" aria-hidden="true">
      {sun.visible && (
        <span
          className="gd-sky__sun"
          style={{ left: `${sun.left}%`, top: `${sun.top}%`, width: `${sun.width}%`, zIndex: sun.z, '--spin': `${sun.spinSeconds}s` } as React.CSSProperties}
        >
          <img src="/garden/d1/sky/sky_sun.webp" alt="" draggable={false} />
        </span>
      )}
      {moon.visible && (
        <span
          className="gd-sky__moon"
          style={{ left: `${moon.left}%`, top: `${moon.top}%`, width: `${moon.width}%`, zIndex: moon.z, '--r': `${moon.rot}deg` } as React.CSSProperties}
        >
          <img src="/garden/d1/sky/sky_moon.webp" alt="" draggable={false} />
        </span>
      )}
      {STARS.map((st, i) => (
        <img
          key={i}
          className="gd-sky__star"
          src={`/garden/d1/sky/${st.img}.webp`}
          alt=""
          draggable={false}
          style={{ left: `${st.left}%`, top: `${st.top}%`, width: `${st.width}%`, animationDelay: `${st.delay}s`, animationDuration: `${2.2 + (i % 3) * 0.6}s` }}
        />
      ))}
    </div>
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
    <div
      className="gd-garden"
      role="group"
      aria-label={G.aria}
      style={{ '--ol': `${layout.outlineThicknessCqw}cqw` } as React.CSSProperties}
    >
      <Sky />
      <svg className="gd-garden__arc" viewBox="-30 -70 1260 860" aria-hidden="true">
        <defs>
          <path id="gd-arc" d="M-220 392 A820 452 0 0 1 1420 392" />
        </defs>
        <text fontFamily="Playfair Display, serif" fontStyle="italic" fontSize="64" fill="#E62310">
          <textPath href="#gd-arc" startOffset="50%" textAnchor="middle">{arcQuote}</textPath>
        </text>
      </svg>
      <img className="gd-garden__ground" src="/garden/d1/g_ground15.webp" alt="" style={{ left: '0%', top: '13.837%', width: '100%' }} />
      {OBJECTS.filter((o) => o.visible !== false && !o.clipToGrass).map((o) => (
        <GardenObject key={o.key} o={o} badge={badges[o.key as ObjKey] ?? 0} />
      ))}
      {/* Pieces marked clipToGrass are cut at the grass line by one masked layer. */}
      <div className="gd-garden__clip">
        {OBJECTS.filter((o) => o.visible !== false && o.clipToGrass).map((o) => (
          <GardenObject key={o.key} o={o} badge={badges[o.key as ObjKey] ?? 0} />
        ))}
        {GATE.visible !== false && GATE.clipToGrass && (
          <img className={`gd-garden__gate${GATE.outline ? ' gd-ol' : ''}`} src={srcOf(GATE)} alt="" style={posStyle(GATE)} />
        )}
        {FLAMINGO.visible !== false && FLAMINGO.clipToGrass && (
          <img className={`gd-garden__deco${FLAMINGO.outline ? ' gd-ol' : ''}`} src={srcOf(FLAMINGO)} alt="" style={posStyle(FLAMINGO)} />
        )}
      </div>
      {GATE.visible !== false && !GATE.clipToGrass && (
        <img className={`gd-garden__gate${GATE.outline ? ' gd-ol' : ''}`} src={srcOf(GATE)} alt="" style={posStyle(GATE)} />
      )}
      {HOTSPOTS.filter((o) => o.visible !== false).map((o) => (
        <GardenObject key={o.key} o={o} badge={0} />
      ))}
      {KKOTTI.visible !== false && (
      <a
        className={`gd-kkotti${KKOTTI.outline ? ' gd-ol' : ''}`}
        href="#todo"
        aria-label={todayCount > 0 ? `${G.kkottiAria} · ${todayCount}` : G.kkottiAria}
        style={posStyle(KKOTTI)}
      >
        <img src="/garden/d1/symbol-color.svg" alt="" draggable={false} />
        <span className="gd-kkotti__bub">
          {G.kkottiBubble}
          {todayCount > 0 && <b>{todayCount}</b>}
        </span>
      </a>
      )}
      {FLAMINGO.visible !== false && !FLAMINGO.clipToGrass && (
        <img className={`gd-garden__deco${FLAMINGO.outline ? ' gd-ol' : ''}`} src={srcOf(FLAMINGO)} alt="" style={posStyle(FLAMINGO)} />
      )}
      {SATIN.visible !== false && (
        <div className="gd-satin" style={posStyle(SATIN)} aria-hidden="true">
          <img src={srcOf(SATIN)} alt="" />
          <span className="gd-hw">{G.satin}</span>
        </div>
      )}
    </div>
  );
}
