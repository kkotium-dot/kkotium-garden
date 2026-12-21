// src/components/garden-scene/TonightCard.tsx
// P4.7 #4 Tonight's Garden (board v6): the day-close card at the top of the
// dashboard, shown on the night theme only. Date and time line, yarn
// lettering, then the same receipt grammar as Today's Garden: pink title
// strip, four cells (SALES, ORDERS, SHIPPED, DECIDE), a TODAY list (first
// order, sales against the same weekday last week, products saved today,
// shipments left) and three TOMORROW check lines, tonight's line signed
// 'xo kkotti', the moon in the polaroid. One button: close the day (folds the
// card until the next KST day, saved on this device only).
// Values come from summary.todayClose (data lane). Nothing that reads the
// clock or storage runs before mount (#427).

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { pickGardenQuote, currentGardenTheme } from '@/lib/garden/garden-quotes';
import S from './TonightCard.strings.ko.json';
import { ReceiptShell, ReceiptTitle, ReceiptCells, ReceiptList, ReceiptFoot, type ReceiptCell, type ReceiptRow } from './GardenReceipt';

const CLOSED_KEY = 'kk-tonight-closed';

type Close = NonNullable<NonNullable<ReturnType<typeof useDashboardStats>['data']>['todayClose']>;

const won = (n: number | null) => (n == null ? '—' : `₩${n.toLocaleString('ko-KR')}`);
const num = (n: number | null) => (n == null ? '—' : n.toLocaleString('ko-KR'));
const fill = (s: string, k: string, v: string | number) => s.replace(`{${k}}`, String(v));

function kstParts(d: Date) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul', weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return f.format(d);
}
function kstTime(iso: string) {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
function kstWeekday(date: string) {
  return S.weekdays[new Date(`${date}T12:00:00+09:00`).getUTCDay()];
}

function cells(c: Close): ReceiptCell[] {
  const total = c.shippedToday != null && c.ordersToShipToday != null ? c.shippedToday + c.ordersToShipToday : null;
  return [
    { label: S.sales, value: won(c.salesToday) },
    { label: S.orders, value: num(c.ordersToday) },
    { label: S.shipped, value: c.shippedToday == null || total == null ? '—' : `${c.shippedToday}/${total}` },
    { label: S.decide, value: num(c.decisionsPending) },
  ];
}

function todayRows(c: Close): ReceiptRow[] {
  const day = kstWeekday(c.date);
  let vs = '—';
  let up: boolean | null = null;
  if (c.salesToday != null && c.salesSameWeekdayLastWeek != null) {
    if (c.salesSameWeekdayLastWeek > 0) {
      const pct = Math.round(((c.salesToday - c.salesSameWeekdayLastWeek) / c.salesSameWeekdayLastWeek) * 100);
      up = pct >= 0;
      vs = `${pct >= 0 ? '+' : ''}${pct}%`;
    }
  }
  const vsLabel = c.salesSameWeekdayLastWeek === 0 ? fill(S.vsNone, 'day', day) : fill(S.vsLabel, 'day', day);
  const first = c.firstOrderAt ? kstTime(c.firstOrderAt) : c.ordersToday === 0 ? S.firstOrderNone : '—';
  return [
    { key: 'first', label: S.firstOrder, value: first },
    { key: 'vs', label: vsLabel, value: vs, hot: up === false },
    { key: 'rescued', label: S.rescuedLabel, value: c.rescuedToday == null ? '—' : `${c.rescuedToday}${S.unitCount}`, hot: (c.rescuedToday ?? 0) > 0 },
    { key: 'ship', label: S.toShipLabel, value: c.ordersToShipToday == null ? '—' : `${c.ordersToShipToday}${S.unitCase}`, href: '/orders', hot: (c.ordersToShipToday ?? 0) > 0 },
  ];
}

export default function TonightCard() {
  const { data } = useDashboardStats({ period: 'all' });
  const close = data?.todayClose;
  const [mounted, setMounted] = useState(false);
  const [night, setNight] = useState(false);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [stamp, setStamp] = useState('');
  const [line, setLine] = useState('');

  useEffect(() => {
    setMounted(true);
    const sync = () => {
      setNight(currentGardenTheme() === 'night');
      const now = new Date();
      setStamp(kstParts(now));
      setLine(pickGardenQuote({ now, theme: 'night' }).text);
    };
    sync();
    try { setClosedFor(localStorage.getItem(CLOSED_KEY)); } catch { /* private mode */ }
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const t = window.setInterval(() => setStamp(kstParts(new Date())), 30_000);
    return () => { obs.disconnect(); window.clearInterval(t); };
  }, []);

  if (!mounted || !night || !close) return null;

  const folded = closedFor === close.date;
  const setFold = (on: boolean) => {
    const v = on ? close.date : null;
    setClosedFor(v);
    try { if (v) localStorage.setItem(CLOSED_KEY, v); else localStorage.removeItem(CLOSED_KEY); } catch { /* private mode */ }
  };

  if (folded) {
    return (
      <section className="gd-tonight is-folded" aria-label={S.aria}>
        <p className="gd-tonight__asleep">{S.closedLine}</p>
        <button type="button" className="gd-tonight__btn gd-tonight__btn--line" onClick={() => setFold(false)}>{S.reopen}</button>
      </section>
    );
  }

  const todos = close.tomorrow.slice(0, 3);
  const tomorrowRows: ReceiptRow[] = todos.length
    ? todos.map((t) => ({ key: t.key, label: fill(S.todo[t.key].label, 'n', t.count), href: S.todo[t.key].href, check: true }))
    : [{ key: 'none', label: S.tomorrowNone, check: true }];
  return (
    <section className="gd-tonight" aria-label={S.aria}>
      <p className="gd-tonight__stamp">{stamp}</p>
      <img className="gd-tonight__yarn" src="/garden/d1/night/yarn_think_outside_the_vase.webp" alt={S.yarnAlt} width={1218} height={541} />
      <div className="gd-tonight__rc">
        <ReceiptShell tone="night" art="moon">
          <div className="gd-rc__title"><ReceiptTitle text={S.title} /></div>
          <ReceiptCells cells={cells(close)} />
          <ReceiptList
            empty="—"
            sections={[
              { title: S.today, rows: todayRows(close) },
              { title: S.tomorrow, rows: tomorrowRows },
            ]}
          />
          <ReceiptFoot line={line} sign={S.sign} />
        </ReceiptShell>
      </div>
      <div className="gd-tonight__btns">
        <button type="button" className="gd-tonight__btn" onClick={() => setFold(true)}>{S.close}</button>
      </div>
    </section>
  );
}
