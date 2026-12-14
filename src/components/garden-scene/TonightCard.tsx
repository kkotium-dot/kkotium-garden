'use client';
// src/components/garden-scene/TonightCard.tsx
// P4.6 #5 Tonight's Garden (board v5): the day-close card at the top of the
// dashboard, shown on the night theme only. Date and time line, yarn
// lettering, then a torn pink paper card: four numbers (sales vs the same
// weekday last week, orders with the first order time, shipped / today's
// total, disposition decisions with products saved today), up to three
// to-dos for tomorrow, tonight's line signed 'xo kkotti', and two buttons:
// close the day (folds the card until the next KST day, saved on this device
// only) and save the card as a PNG drawn locally (nothing is sent anywhere).
// Values come from summary.todayClose (data lane). Nothing that reads the
// clock or storage runs before mount (#427).

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useDashboardStats } from '@/lib/hooks/useDashboardData';
import { pickGardenQuote, currentGardenTheme } from '@/lib/garden/garden-quotes';
import S from './TonightCard.strings.ko.json';

const CLOSED_KEY = 'kk-tonight-closed';
const TORN = 'polygon(0% 3%, 6% 0%, 13% 2.5%, 21% .5%, 30% 3%, 41% 1%, 52% 3.5%, 63% .5%, 74% 2.5%, 85% 0%, 94% 2%, 100% .5%, 99% 14%, 100% 31%, 98.5% 49%, 100% 66%, 98.8% 83%, 100% 99%, 90% 97.5%, 79% 100%, 67% 98%, 55% 100%, 43% 97.8%, 31% 100%, 19% 98%, 9% 100%, 0% 98%, 1.2% 81%, 0% 63%, 1.4% 45%, 0% 27%, 1% 12%)';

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

interface Cell { label: string; big: string; sub: string; up?: boolean | null }

function cells(c: Close): Cell[] {
  const day = kstWeekday(c.date);
  let salesSub = '';
  let up: boolean | null = null;
  if (c.salesToday != null && c.salesSameWeekdayLastWeek != null) {
    if (c.salesSameWeekdayLastWeek > 0) {
      const pct = Math.round(((c.salesToday - c.salesSameWeekdayLastWeek) / c.salesSameWeekdayLastWeek) * 100);
      up = pct >= 0;
      salesSub = `${fill(S.vsLastWeek, 'day', day)} ${pct >= 0 ? '+' : ''}${pct}%`;
    } else {
      salesSub = fill(S.lastWeekNone, 'day', day);
    }
  }
  const total = c.shippedToday != null && c.ordersToShipToday != null ? c.shippedToday + c.ordersToShipToday : null;
  return [
    { label: S.sales, big: won(c.salesToday), sub: salesSub, up },
    { label: S.orders, big: num(c.ordersToday), sub: c.firstOrderAt ? fill(S.firstAt, 'time', kstTime(c.firstOrderAt)) : c.ordersToday === 0 ? S.noOrder : '' },
    { label: S.shipped, big: c.shippedToday == null || total == null ? '—' : `${c.shippedToday}/${total}`, sub: S.shippedSub },
    { label: S.decide, big: num(c.decisionsPending), sub: c.rescuedToday ? fill(S.rescued, 'n', c.rescuedToday) : S.decideSub },
  ];
}

async function savePng(c: Close, stamp: string, line: string) {
  const W = 1080, H = 1080;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  if (!x) return;
  const load = (src: string) => new Promise<HTMLImageElement | null>((res) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src;
  });
  const [ink, card, yarn] = await Promise.all([
    load('/garden/d1/night/night_ink_paper.webp'), load('/garden/d1/night/night_pink_card.webp'), load('/garden/d1/night/yarn_think_outside_the_vase.webp'),
  ]);
  await document.fonts?.ready;
  const css = getComputedStyle(document.documentElement);
  const mono = css.getPropertyValue('--gd-font-mono').trim() || 'monospace';
  const serif = css.getPropertyValue('--gd-font-serif').trim() || 'serif';
  const hand = css.getPropertyValue('--gd-font-hand').trim() || 'cursive';
  x.fillStyle = '#201010'; x.fillRect(0, 0, W, H);
  if (ink) x.drawImage(ink, 0, 0, W, H);
  x.fillStyle = '#FFA2D7'; x.textAlign = 'center';
  x.font = `500 22px ${mono}`; x.fillText(stamp, W / 2, 64);
  if (yarn) { const w = 560, h = (yarn.height / yarn.width) * w; x.drawImage(yarn, (W - w) / 2, 84, w, h); }
  const cx = 90, cy = 360, cw = W - 180, ch = 640;
  x.save(); x.beginPath(); x.moveTo(cx, cy + 8); x.lineTo(cx + cw * .3, cy); x.lineTo(cx + cw * .7, cy + 10); x.lineTo(cx + cw, cy);
  x.lineTo(cx + cw - 6, cy + ch); x.lineTo(cx + cw * .5, cy + ch - 10); x.lineTo(cx, cy + ch); x.closePath(); x.clip();
  x.fillStyle = '#FFA2D7'; x.fillRect(cx, cy, cw, ch);
  if (card) x.drawImage(card, cx, cy, cw, ch);
  x.restore();
  x.textAlign = 'center'; x.fillStyle = '#E62310';
  x.font = `40px ${hand}`; x.fillText(S.title, W / 2, cy + 62);
  x.fillStyle = '#201010';
  cells(c).forEach((cell, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const tx = cx + 60 + col * (cw / 2), ty = cy + 112 + row * 150;
    x.textAlign = 'left';
    x.font = `600 20px ${mono}`; x.fillText(cell.label, tx, ty);
    x.font = `700 54px ${serif}`; x.fillText(cell.big, tx, ty + 60);
    x.font = `500 20px Pretendard, sans-serif`; x.fillText(cell.sub, tx, ty + 96);
  });
  x.font = `600 20px ${mono}`; x.fillText(S.tomorrow, cx + 60, cy + 440);
  x.font = `500 24px Pretendard, sans-serif`;
  const todos = c.tomorrow.slice(0, 3);
  (todos.length ? todos.map((t) => fill(S.todo[t.key].label, 'n', t.count)) : [S.tomorrowNone])
    .forEach((t, i) => x.fillText(`· ${t}`, cx + 60, cy + 478 + i * 34));
  x.textAlign = 'center';
  x.font = `italic 30px ${serif}`; x.fillText(line, W / 2, cy + ch - 56);
  x.font = `36px ${hand}`; x.fillStyle = '#E62310'; x.fillText(S.sign, W / 2 + 260, cy + ch - 18);
  cv.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fill(S.fileName, 'date', c.date);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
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
  return (
    <section className="gd-tonight" aria-label={S.aria}>
      <p className="gd-tonight__stamp">{stamp}</p>
      <img className="gd-tonight__yarn" src="/garden/d1/night/yarn_think_outside_the_vase.webp" alt={S.yarnAlt} width={1218} height={541} />
      <div className="gd-tonight__card" style={{ '--torn': TORN } as React.CSSProperties}>
        <h2 className="gd-tonight__title gd-hw">{S.title}</h2>
        <dl className="gd-tonight__nums">
          {cells(close).map((c) => (
            <div key={c.label} className="gd-tonight__num">
              <dt>{c.label}</dt>
              <dd>
                <b>{c.big}</b>
                {c.sub && <span className={c.up == null ? undefined : c.up ? 'is-up' : 'is-down'}>{c.sub}</span>}
              </dd>
            </div>
          ))}
        </dl>
        <div className="gd-tonight__tomorrow">
          <h3>{S.tomorrow}</h3>
          {todos.length ? (
            <ul>
              {todos.map((t) => (
                <li key={t.key}><Link href={S.todo[t.key].href}>{fill(S.todo[t.key].label, 'n', t.count)}</Link></li>
              ))}
            </ul>
          ) : (
            <p>{S.tomorrowNone}</p>
          )}
        </div>
        <p className="gd-tonight__line">{line}</p>
        <p className="gd-tonight__sign gd-hw">{S.sign}</p>
        <div className="gd-tonight__btns">
          <button type="button" className="gd-tonight__btn" onClick={() => setFold(true)}>{S.close}</button>
          <button type="button" className="gd-tonight__btn gd-tonight__btn--line" onClick={() => savePng(close, stamp, line)}>{S.save}</button>
        </div>
      </div>
    </section>
  );
}
