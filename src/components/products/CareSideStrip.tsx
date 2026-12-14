'use client';
// P4.4 (P4-CARE-SIDE B): the PageCare15 side column (price check + zombie
// revival) laid out as a band above the garden care table. Read only: the
// price-review list shares the dashboard's SWR entry, the zombie counts come
// from the page's own tab counts and the dashboard disposition count.

import Link from 'next/link';
import useSWR from 'swr';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import S from './CareSideStrip.strings.ko.json';

interface PriceResponse {
  success?: boolean;
  counts?: { total?: number; warn?: number; suggest?: number };
}
const priceFetcher = (url: string): Promise<PriceResponse> => fetch(url).then((r) => r.json());

const fmt = (n: number | undefined | null) => (typeof n === 'number' ? n.toLocaleString('ko-KR') : S.empty);

export default function CareSideStrip({ zombie, reactivation }: { zombie: number; reactivation: number }) {
  const { data } = useSWR<PriceResponse>('/api/products/price-review', priceFetcher, {
    refreshInterval: 300_000,
    revalidateOnFocus: false,
    dedupingInterval: 60_000,
    keepPreviousData: true,
  });
  const { data: stats } = useDashboardStats({ period: 'all' });
  const c = data?.success ? data.counts : undefined;

  return (
    <div className="gd-care__side">
      <section className="gd-care__price">
        <div className="gd-hw gd-care__hand">{S.price.hand}</div>
        <div className="gd-mono gd-care__big">{fmt(c?.total)}</div>
        <div className="gd-care__pmeta">
          <p>{S.price.sub}</p>
          <span className="gd-care__ptag is-red">{S.price.warn} {fmt(c?.warn)}</span>
          <span className="gd-care__ptag">{S.price.suggest} {fmt(c?.suggest)}</span>
        </div>
        <Link href={S.price.href} className="gd-care__look gd-hw">{S.price.cta}</Link>
      </section>
      <section className="gd-care__zombie">
        <div className="gd-care__zh">
          <h3>{S.zombie.title}</h3>
          <span className="gd-eyebrow">{S.zombie.eyebrow}</span>
        </div>
        <Link href={S.zombie.foundHref} className="gd-care__kv"><span>{S.zombie.found}</span><span className="gd-mono">{fmt(zombie)}</span></Link>
        <Link href={S.zombie.reactivateHref} className="gd-care__kv"><span>{S.zombie.reactivate}</span><span className="gd-mono">{fmt(reactivation)}</span></Link>
        <Link href={S.zombie.decideHref} className="gd-care__kv"><span>{S.zombie.decide}</span><span className="gd-mono">{fmt(stats?.dispositionPending)}</span></Link>
      </section>
    </div>
  );
}
