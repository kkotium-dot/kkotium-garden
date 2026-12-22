'use client';
// src/app/login/LoginScreen.tsx
// SEC-LOGIN (#434) one-password login, P4.7 look (board v6, login round 2).
// Day: the operator's red paper (board v8, option A), the sun
// turning once in 40s at the top right, pink yarn lettering, the whole
// KKOTIUM gate in the middle and the login window lapping over its lower
// part. The window has a keyhole before the password field and a silver key
// at its top right. Typing brings the key to the keyhole; a right key goes in
// and turns (0.7s), the gate doors swing open (1.2s) with 'come on in, bee!',
// then the page moves on. A wrong key bounces off the keyhole, the window
// shakes and 'oops, wrong key. try again?' shows.
// Night: ink paper, twinkling silver stars, the moon at the top left, the
// gate dimmed (.72) and a torn pink card with an ink tape label.
// Both: hand-drawn doodles in the background (board v8): flowers, butterflies
// and bees by day, stars and flowers by night.
// Reduced motion: no animation, the page moves on at once.
// Day/night comes from the server (KST); a saved kk-theme wins after mount.
// The choice is mirrored on <html data-theme> (not stored) so the quote
// follows it.
// Desktop (>= 1024px): every object sits where docs/design/login-layout.json
// says, in % of a 1440x900 frame that fits the window. Yarn, gate, window and
// quote share one vertical axis (left = 50 - width/2); keep it when the values
// change. Phone and tablet keep the flow layout.
// /login?test=1 only checks the password: no cookie, no redirect.

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useGardenQuote } from '@/lib/garden/useGardenQuote';
import layout from '../../../docs/design/login-layout.json';
import S from './login.strings.ko.json';

type Spot = { left: number; top: number; width: number; rot: number; z: number; visible: boolean };

// CSS variables only; the desktop media query is what reads them.
function spot(o: Spot): Record<string, string | number> {
  return { '--x': `${o.left}%`, '--y': `${o.top}%`, '--w': `${o.width}%`, '--rot': `${o.rot}deg`, '--z': o.z, '--d': o.visible ? 'block' : 'none' };
}

const DESKTOP = '(min-width: 1024px)';
// A px value of the 1440px frame, as a share of the frame width.
const u = (px: number) => `${+(px / 14.4).toFixed(3)}cqw`;

function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  return next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/dashboard';
}

const TORN = 'polygon(0% 3%, 6% 0%, 13% 2.5%, 21% .5%, 30% 3%, 41% 1%, 52% 3.5%, 63% .5%, 74% 2.5%, 85% 0%, 94% 2%, 100% .5%, 99% 14%, 100% 31%, 98.5% 49%, 100% 66%, 98.8% 83%, 100% 99%, 90% 97.5%, 79% 100%, 67% 98%, 55% 100%, 43% 97.8%, 31% 100%, 19% 98%, 9% 100%, 0% 98%, 1.2% 81%, 0% 63%, 1.4% 45%, 0% 27%, 1% 12%)';
// Silver stars (night): picture, left %, top %, width px, delay s.
const STARS: [string, number, number, number, number][] = [
  ['star_a', 8, 14, 34, 0], ['star_c', 22, 70, 22, .6], ['star_b', 84, 12, 28, 1.1],
  ['star_d', 91, 58, 20, .3], ['star_e', 14, 44, 18, 1.5], ['star_a', 76, 86, 26, .9],
];
// Hand-drawn doodles (board v8): [shape, width px, side, side %, top %,
// phone left %, phone top %, motion]. They sit only in free space around the
// yarn lettering, gate, window and quote: sides on wide screens, the bands
// above and below on phones. Any that would still touch one is hidden.
type Doodle = [keyof typeof DOODLE, number, 'left' | 'right', number, number, number, number, ('fl' | 'tw')?];
const DOODLE_AVOID = '.kk-login__yarn, .kk-login__sun, .kk-login__moon, .kk-login__star, .kk-login__gatewrap, .kk-login__slot, .kk-login__keyimg, .kk-login__quote';
const DOODLE = {
  daisy: { box: '0 0 40 48', d: [0, 45, 90, 135, 180, 225, 270, 315] },
  tulip: { box: '0 0 40 48', d: 'M12 14C12 24 16 28 20 28C24 28 28 24 28 14L24 18L20 10L16 18ZM20 28V46M20 40C14 38 12 34 11 31M20 38C26 36 28 33 29 30' },
  butterfly: { box: '0 0 60 52', d: 'M30 24C20 8 6 10 10 22C12 29 22 28 30 24ZM30 24C40 8 54 10 50 22C48 29 38 28 30 24ZM30 26C22 34 16 42 22 46C27 48 30 38 30 26ZM30 26C38 34 44 42 38 46C33 48 30 38 30 26ZM30 20C28 12 26 8 23 6M30 20C32 12 34 8 37 6' },
  bee: { box: '0 0 52 44', d: 'M16 30a12 8 0 1 0 24 0a12 8 0 1 0-24 0M22 23V37M28 22V38M34 23V37M26 22C22 12 14 12 16 20C17 24 22 24 26 22ZM31 22C34 12 42 12 40 20C39 24 34 24 31 22ZM16 30H12M40 28L46 30' },
  star: { box: '0 0 40 40', d: 'M20 4L23 16L36 20L23 24L20 36L17 24L4 20L17 16Z' },
};
const DAY_DOODLES: Doodle[] = [
  ['daisy', 49, 'left', 3, 19, 5, 1.5], ['butterfly', 49, 'left', 15, 11, 30, 3, 'fl'], ['butterfly', 67, 'right', 4, 24, 52, 1, 'fl'],
  ['bee', 55, 'left', 5, 43, 6, 90, 'fl'], ['tulip', 44, 'right', 6, 53, 29, 90], ['daisy', 38, 'left', 8, 80, 52, 91], ['bee', 44, 'right', 7, 75, 76, 90, 'fl'],
];
const NIGHT_DOODLES: Doodle[] = [
  ['star', 23, 'right', 6, 14, 32, 2, 'tw'], ['star', 32, 'left', 5, 26, 52, 3.5, 'tw'], ['star', 26, 'right', 9, 43, 72, 2, 'tw'],
  ['star', 20, 'left', 10, 53, 90, 7, 'tw'], ['tulip', 41, 'left', 4, 76, 8, 90], ['daisy', 44, 'right', 5, 74, 58, 90], ['tulip', 35, 'right', 16, 84, 80, 91],
];

function Doodles({ list, spots }: { list: Doodle[]; spots: Spot[] }) {
  return (
    <>
      {list.map(([shape, width, side, x, y, mx, my, motion], i) => (
        <svg
          key={i}
          className={`kk-login__dd${motion ? ` is-${motion}` : ''}`}
          style={{ '--mw': `${width}px`, [side === 'left' ? '--l' : '--r']: `${x}%`, '--t': `${y}%`, '--ml': `${mx}%`, '--mt': `${my}%`, animationDelay: `${(i % 4) * -0.9}s`, ...spot(spots[i]) } as React.CSSProperties}
          viewBox={DOODLE[shape].box}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {shape === 'daisy' ? (
            <>
              <circle cx="20" cy="20" r="4" />
              {DOODLE.daisy.d.map((a, p) => (
                <path key={a} d={p % 2 ? 'M20 16C16 9 24 9 20 16' : 'M20 16C15 9 25 9 20 16'} transform={`rotate(${a} 20 20)`} />
              ))}
              <path d="M20 28C21 34 19 38 21 44M21 38C25 36 28 37 30 35" />
            </>
          ) : (
            <path d={DOODLE[shape].d} />
          )}
        </svg>
      ))}
    </>
  );
}

// Door hinges as a share of the gate picture width (819px): left door from
// the left hinge to the seam, right door from the seam to the right hinge.
const HINGE_L = 18.3;
const SEAM = 51.3;
const HINGE_R = 84.3;
const TURN_MS = 700;
const OPEN_MS = 1200;

const CSS = `
.kk-login { position: fixed; inset: 0; z-index: 9999; overflow-y: auto; font-family: Pretendard, -apple-system, sans-serif; color: var(--gd-ink);
  background: #B5122A url('/garden/d1/red_paper.webp') center / cover; }
.kk-login.is-night { background: var(--gd-ink) url('/garden/d1/night/night_ink_paper.webp') center / cover; }
.kk-login__frame { display: contents; }
.kk-login__in { position: relative; min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 28px 16px 36px; box-sizing: border-box; }
.kk-login__yarn { position: relative; width: min(440px, 82vw); margin-bottom: -6px; z-index: 2; }
.kk-login__yarn img { position: relative; display: block; width: 100%; height: auto; }
.kk-login__sun { position: absolute; right: 5%; top: 4%; width: min(150px, 22vw); pointer-events: none; z-index: 1; }
.kk-login__sun img { display: block; width: 100%; height: auto; animation: kk-login-sun 40s linear infinite; }
.kk-login__moon { position: absolute; left: 6%; top: 5%; width: min(110px, 18vw); pointer-events: none; z-index: 1; display: none; transform: rotate(-8deg); animation: kk-login-sway 6s ease-in-out infinite; }
.kk-login__moon img { display: block; width: 100%; height: auto; }
.kk-login.is-night .kk-login__sun { display: none; }
.kk-login.is-night .kk-login__moon { display: block; }
@keyframes kk-login-sun { to { transform: rotate(360deg); } }
@keyframes kk-login-sway { 0%, 100% { transform: rotate(-12deg); } 50% { transform: rotate(-4deg); } }
.kk-login__stage { position: relative; width: min(520px, 94vw); }
.kk-login__gatewrap { position: relative; perspective: 1100px; }
.kk-login__gate { display: block; width: 100%; height: auto; transition: filter .4s ease; }
.kk-login__gate--posts { clip-path: polygon(0 0, ${HINGE_L}% 0, ${HINGE_L}% 100%, ${HINGE_R}% 100%, ${HINGE_R}% 0, 100% 0, 100% 100%, 0 100%); }
.kk-login__gate--l, .kk-login__gate--r { position: absolute; inset: 0; transition: transform ${OPEN_MS}ms cubic-bezier(.45,.05,.3,1) ${TURN_MS}ms; }
.kk-login__gate--l { clip-path: polygon(${HINGE_L}% 0, ${SEAM}% 0, ${SEAM}% 100%, ${HINGE_L}% 100%); transform-origin: ${HINGE_L}% 50%; }
.kk-login__gate--r { clip-path: polygon(${SEAM}% 0, ${HINGE_R}% 0, ${HINGE_R}% 100%, ${SEAM}% 100%); transform-origin: ${HINGE_R}% 50%; }
.kk-login.is-open .kk-login__gate--l { transform: rotateY(78deg); }
.kk-login.is-open .kk-login__gate--r { transform: rotateY(-78deg); }
.kk-login.is-night .kk-login__gate { filter: brightness(.72); }
.kk-login__slot { position: absolute; left: 50%; top: 75%; width: min(330px, 86vw); transform: translateX(-50%); z-index: 3; }
.kk-login .gd-win { width: 100%; border: 1px solid var(--gd-ink); }
.kk-login .gd-win__title { font-family: Pretendard, -apple-system, sans-serif; }
.kk-login__body { padding: 20px 22px 20px; display: flex; flex-direction: column; }
.kk-login__line { margin: 0 0 14px; text-align: center; font-family: var(--gd-font-hand); font-size: 22px; line-height: 1.15; color: var(--gd-red); }
.kk-login__label { margin-bottom: 6px; font-family: var(--gd-font-mono); font-size: 11px; letter-spacing: .18em; }
.kk-login__keyrow { display: flex; align-items: center; gap: 8px; }
.kk-login__hole { display: block; flex-shrink: 0; width: 32px; height: 44px; object-fit: contain; }
.kk-login__input { flex: 1; min-width: 0; box-sizing: border-box; height: 44px; padding: 0 14px; font-size: 15px; border: 1px solid var(--gd-ink); border-radius: 0;
  background: var(--gd-pink-mid); color: var(--gd-ink); outline: none; font-family: inherit; }
.kk-login__input::placeholder { color: rgba(32, 16, 16, .55) !important; font-family: var(--gd-font-serif); font-style: italic; }
.kk-login__input:focus { box-shadow: inset 0 0 0 1px var(--gd-ink); }
.kk-login__err { min-height: 18px; margin: 6px 0 0; font-family: var(--gd-font-serif); font-style: italic; font-size: 13px; color: var(--gd-red); }
.kk-login__err.is-ok { color: var(--gd-ink); }
.kk-login__btn { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 8px; width: 100%; height: 44px; border: 1px solid var(--gd-ink); border-radius: 22px; background: var(--gd-red);
  color: #fff; font-family: var(--gd-font-hand); font-size: 22px; cursor: pointer; }
.kk-login__btnkey { flex-shrink: 0; transform: rotate(-35deg); transition: transform .5s cubic-bezier(.3,1.2,.5,1); }
.kk-login__btn:active .kk-login__btnkey, .kk-login__btn.is-busy .kk-login__btnkey { transform: rotate(325deg); }
.kk-login__btn:disabled { background: var(--gd-pink); color: var(--gd-ink); cursor: default; }
.kk-login__card { position: relative; }
.kk-login__card::before { content: ''; position: absolute; inset: 0; clip-path: ${TORN};
  background: var(--gd-pink) url('/garden/d1/night/night_pink_card.webp') center / cover; }
.kk-login__card .kk-login__body { position: relative; padding-top: 30px; }
.kk-login__tape { position: absolute; left: 50%; top: -13px; z-index: 2; transform: translateX(-50%) rotate(-3deg); white-space: nowrap;
  padding: 6px 18px; background: var(--gd-ink); color: var(--gd-pink); font-size: 13px; font-weight: 600; letter-spacing: .02em;
  clip-path: polygon(0 8%, 4% 0, 9% 10%, 14% 0, 86% 0, 91% 12%, 96% 0, 100% 9%, 100% 92%, 96% 100%, 91% 88%, 86% 100%, 14% 100%, 9% 90%, 4% 100%, 0 91%); }
.kk-login__card .kk-login__line { color: var(--gd-ink); }
.kk-login__card .kk-login__btn { background: var(--gd-ink); color: var(--gd-pink); }
.kk-login__card .kk-login__btn:disabled { background: rgba(32, 16, 16, .55); color: var(--gd-pink-mid); }
.kk-login__card .kk-login__input { background: var(--gd-pink-mid); }
.kk-login__quote { position: relative; z-index: 2; margin: 18px 0 0; max-width: 520px; text-align: center; font-family: var(--gd-font-serif); font-style: italic;
  font-size: 20px; line-height: 1.35; color: var(--gd-pink-mid); }
.kk-login.is-night .kk-login__quote { color: var(--gd-pink); }
.kk-login__star { position: absolute; left: var(--l); top: var(--t); width: var(--mw); display: none; height: auto; pointer-events: none; animation: kk-login-twinkle 1.8s ease-in-out infinite; }
.kk-login.is-night .kk-login__star { display: block; }
@keyframes kk-login-twinkle { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .25; transform: scale(.7); } }
.kk-login__dd { position: absolute; width: var(--mw); left: var(--l, auto); right: var(--r, auto); top: var(--t); height: auto; pointer-events: none; color: var(--gd-pink-pale, #FFF3F9); opacity: .9; }
.kk-login.is-night .kk-login__dd { color: #FFC2E3; opacity: .85; }
.kk-login__dd.is-fl { animation: kk-login-float 4s ease-in-out infinite alternate; }
.kk-login__dd.is-tw { animation: kk-login-twinkle 2.4s ease-in-out infinite alternate; }
@keyframes kk-login-float { to { transform: translateY(-6px) rotate(6deg); } }
/* Silver key: the wrapper never moves (it is measured); the picture does. */
.kk-login__key { position: absolute; right: -34px; top: -64px; width: 62px; z-index: 5; pointer-events: none; }
.kk-login__keyimg { display: block; width: 100%; height: auto; transform-origin: 14% 88%; transform: rotate(16deg);
  transition: transform .55s cubic-bezier(.3,1.3,.5,1); filter: drop-shadow(0 2px 3px rgba(32,16,16,.35)); }
.kk-login.has-text .kk-login__keyimg { transform: translate(calc(var(--kx, 0px) * .86), calc(var(--ky, 0px) * .86)) rotate(4deg); }
.kk-login.is-turning .kk-login__keyimg { transition: none; animation: kk-key-turn ${TURN_MS}ms ease-in-out forwards; }
.kk-login.is-wrong .kk-login__keyimg { animation: kk-key-bounce .6s ease-out; }
@keyframes kk-key-turn {
  0% { transform: translate(calc(var(--kx, 0px) * .86), calc(var(--ky, 0px) * .86)) rotate(4deg) scale(1); }
  40% { transform: translate(var(--kx, 0px), var(--ky, 0px)) rotate(0deg) scale(.55); }
  100% { transform: translate(var(--kx, 0px), var(--ky, 0px)) rotate(90deg) scale(.55); }
}
@keyframes kk-key-bounce {
  0% { transform: translate(var(--kx, 0px), var(--ky, 0px)) rotate(0deg) scale(.6); }
  35% { transform: translate(calc(var(--kx, 0px) + 46px), calc(var(--ky, 0px) - 46px)) rotate(30deg) scale(1); }
  60% { transform: translate(calc(var(--kx, 0px) * .9 + 12px), calc(var(--ky, 0px) * .9 - 10px)) rotate(-8deg) scale(.9); }
  100% { transform: translate(calc(var(--kx, 0px) * .86), calc(var(--ky, 0px) * .86)) rotate(4deg) scale(1); }
}
.kk-login.is-wrong .kk-login__slot > form { animation: kk-login-shake .42s cubic-bezier(.36,.07,.19,.97) both; }
@keyframes kk-login-shake {
  10%, 90% { transform: translateX(-2px); } 20%, 80% { transform: translateX(4px); }
  30%, 50%, 70% { transform: translateX(-8px); } 40%, 60% { transform: translateX(8px); }
}
@media (max-width: 640px) {
  .kk-login__stage { width: 100%; }
  .kk-login__slot { position: relative; left: auto; top: auto; transform: none; margin: -16% auto 0; width: min(330px, 92%); }
  .kk-login__key { right: -10px; top: -54px; width: 52px; }
  .kk-login__dd { left: var(--ml); right: auto; top: var(--mt); scale: .7; }
}
/* Tablet: the window stays where it was on the gate (75% down) but takes up
   room in the flow, so the quote comes after it instead of behind it. */
@media (min-width: 641px) and (max-width: 1023px) {
  .kk-login__slot { position: relative; left: auto; top: auto; transform: none; margin: -18.74% auto 0; }
}
@media (prefers-reduced-motion: reduce) {
  .kk-login__sun img, .kk-login__moon, .kk-login__star, .kk-login__dd, .kk-login.is-wrong .kk-login__slot > form, .kk-login.is-wrong .kk-login__keyimg { animation: none; }
  .kk-login__gate--l, .kk-login__gate--r, .kk-login__keyimg, .kk-login__btnkey { transition: none; }
}
@media ${DESKTOP} {
  .kk-login { container-type: size; }
  .kk-login__frame { display: block; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    width: min(100cqw, 160cqh); aspect-ratio: 1440 / 900; container-type: size; }
  .kk-login__in, .kk-login__stage { display: contents; }
  .kk-login .kk-login__yarn, .kk-login .kk-login__gatewrap, .kk-login .kk-login__slot, .kk-login .kk-login__quote,
  .kk-login .kk-login__sun, .kk-login .kk-login__moon, .kk-login .kk-login__star, .kk-login .kk-login__dd {
    position: absolute; left: var(--x); top: var(--y); right: auto; width: var(--w); max-width: none; margin: 0;
    transform: none; rotate: var(--rot); scale: none; z-index: var(--z); }
  .kk-login .kk-login__yarn, .kk-login .kk-login__gatewrap, .kk-login .kk-login__slot, .kk-login .kk-login__quote { display: var(--d); }
  .kk-login .kk-login__sun, .kk-login.is-night .kk-login__moon, .kk-login.is-night .kk-login__star, .kk-login .kk-login__dd { display: var(--d); }
  .kk-login.is-night .kk-login__sun, .kk-login:not(.is-night) .kk-login__moon { display: none; }
  .kk-login .kk-login__moon { animation: none; }
  .kk-login__moon img { animation: kk-login-sway-img 6s ease-in-out infinite; }
  .kk-login__quote { font-size: max(12px, ${u(20)}); }
  .kk-login .gd-win__bar { height: ${u(30)}; gap: ${u(8)}; padding: 0 ${u(10)}; }
  .kk-login .gd-win__lights { gap: ${u(5)}; }
  .kk-login .gd-win__lights i { width: ${u(9)}; height: ${u(9)}; }
  .kk-login .gd-win__title { font-size: max(10px, ${u(12)}); }
  .kk-login__body { padding: ${u(20)} ${u(22)}; }
  .kk-login__card .kk-login__body { padding-top: ${u(30)}; }
  .kk-login__tape { top: ${u(-13)}; padding: ${u(6)} ${u(18)}; font-size: max(10px, ${u(13)}); }
  .kk-login__line { margin-bottom: ${u(14)}; font-size: ${u(22)}; }
  .kk-login__label { margin-bottom: ${u(6)}; font-size: max(9px, ${u(11)}); }
  .kk-login__keyrow { gap: ${u(8)}; }
  .kk-login__hole { width: ${u(32)}; height: ${u(44)}; }
  .kk-login__input { height: ${u(44)}; padding: 0 ${u(14)}; font-size: max(12px, ${u(15)}); }
  .kk-login__err { min-height: ${u(18)}; margin-top: ${u(6)}; font-size: max(11px, ${u(13)}); }
  .kk-login__btn { gap: ${u(8)}; margin-top: ${u(8)}; height: ${u(44)}; border-radius: ${u(22)}; font-size: ${u(22)}; }
  .kk-login__btnkey { width: ${u(22)}; height: ${u(22)}; }
  .kk-login__key { right: ${u(-34)}; top: ${u(-64)}; width: ${u(62)}; }
}
@keyframes kk-login-sway-img { 0%, 100% { transform: rotate(-4deg); } 50% { transform: rotate(4deg); } }
@media (min-width: 1024px) and (prefers-reduced-motion: reduce) { .kk-login__moon img { animation: none; } }
`;

export default function LoginScreen({ initialNight, testMode }: { initialNight: boolean; testMode: boolean }) {
  const [night, setNight] = useState(initialNight);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);
  const [welcome, setWelcome] = useState(false);
  const [checked, setChecked] = useState(false);
  const [open, setOpen] = useState(false);
  const [delta, setDelta] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<HTMLDivElement>(null);
  const holeRef = useRef<HTMLImageElement>(null);
  const goTimer = useRef<number | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem('kk-theme'); } catch { /* private mode */ }
    if (saved === 'night' || saved === 'day') setNight(saved === 'night');
  }, []);

  useEffect(() => {
    const el = document.documentElement;
    if (night) el.setAttribute('data-theme', 'night');
    else el.removeAttribute('data-theme');
  }, [night]);

  useEffect(() => () => { if (goTimer.current !== null) window.clearTimeout(goTimer.current); }, []);

  // The key's wrapper (never transformed) and the keyhole give the distance
  // the key has to travel; measured again after every render and on resize.
  const measure = useCallback(() => {
    const k = keyRef.current;
    const h = holeRef.current;
    if (!k || !h) return;
    const a = k.getBoundingClientRect();
    const b = h.getBoundingClientRect();
    // The key tip (lower left of the picture) goes to the keyhole centre.
    const x = Math.round(b.left + b.width / 2 - (a.left + a.width * 0.14));
    const y = Math.round(b.top + b.height / 2 - (a.top + a.height * 0.88));
    setDelta((d) => (d.x === x && d.y === y ? d : { x, y }));
  }, []);
  const quote = useGardenQuote();

  // Coordinate check for the doodles: hide any that touches an object.
  const clearDoodles = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    // Desktop positions were checked in the tuner: the guard is for the flow layout.
    if (window.matchMedia(DESKTOP).matches) {
      root.querySelectorAll<SVGElement>('.kk-login__dd').forEach((dd) => { dd.style.visibility = ''; });
      return;
    }
    const boxes = Array.from(root.querySelectorAll(DOODLE_AVOID), (el) => el.getBoundingClientRect()).filter((b) => b.width > 0);
    root.querySelectorAll<SVGElement>('.kk-login__dd').forEach((dd) => {
      const a = dd.getBoundingClientRect();
      const hit = boxes.some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
      dd.style.visibility = hit ? 'hidden' : '';
    });
  }, []);
  useEffect(() => {
    clearDoodles();
    window.addEventListener('resize', clearDoodles);
    return () => window.removeEventListener('resize', clearDoodles);
  }, [clearDoodles, night, quote]);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, night, shake]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy || welcome) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, test: testMode }),
      });
      if (res.ok && testMode) {
        setChecked(true);
        setBusy(false);
        return;
      }
      if (res.ok) {
        const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (still) {
          window.location.replace(safeNext());
          return;
        }
        setWelcome(true);
        setOpen(true);
        goTimer.current = window.setTimeout(() => window.location.replace(safeNext()), TURN_MS + OPEN_MS + 500);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error === 'not_configured' ? S.notConfigured : data.error === 'locked' ? S.locked : S.wrongKey);
      if (data.error !== 'not_configured') setShake((n) => n + 1);
    } catch {
      setError(S.network);
    }
    setBusy(false);
  }

  const body = (
    <div className="kk-login__body">
      <p className="kk-login__line">{night ? S.nightLine : S.dayLine}</p>
      <label htmlFor="kk-password" className="kk-login__label">{S.keyLabel}</label>
      <div className="kk-login__keyrow">
        <img ref={holeRef} className="kk-login__hole" src="/garden/d1/sky/keyhole.webp" alt="" width={32} height={44} draggable={false} />
        <input
          id="kk-password"
          className="kk-login__input"
          type="password"
          autoComplete="current-password"
          autoFocus
          placeholder={S.placeholder}
          value={password}
          onChange={(e) => { setPassword(e.target.value); setChecked(false); if (error) setError(''); }}
          aria-invalid={!!error}
          aria-describedby="kk-login-err"
        />
      </div>
      <p id="kk-login-err" className={`kk-login__err${welcome || checked ? ' is-ok' : ''}`} role="alert">{welcome ? S.welcome : checked ? S.testOk : error}</p>
      <button type="submit" className={`kk-login__btn${busy ? ' is-busy' : ''}`} disabled={busy || !password}>
        <svg className="kk-login__btnkey" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="7.5" cy="7.5" r="4" />
          <path d="M10.5 10.5 21 21M17 17l3-3M14 14l2.5-2.5" />
        </svg>
        <span>{busy ? S.busy : S.enter}</span>
      </button>
    </div>
  );

  const at = night ? layout.night : layout.day;
  const doodleSpots = [at.dd1, at.dd2, at.dd3, at.dd4, at.dd5, at.dd6, at.dd7];
  const starSpots = [layout.night.st1, layout.night.st2, layout.night.st3, layout.night.st4, layout.night.st5, layout.night.st6];

  const cls = [
    'kk-login',
    night ? 'is-night' : '',
    shake && !welcome ? 'is-wrong' : '',
    password && !welcome ? 'has-text' : '',
    welcome ? 'is-turning' : '',
    open ? 'is-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={rootRef} className={cls} style={{ '--kx': `${delta.x}px`, '--ky': `${delta.y}px` } as React.CSSProperties}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="kk-login__frame">
      {STARS.map(([img, x, y, w, d], i) => (
        <img
          key={i}
          className="kk-login__star"
          src={`/garden/d1/sky/${img}.webp`}
          alt=""
          draggable={false}
          style={{ '--l': `${x}%`, '--t': `${y}%`, '--mw': `${w}px`, animationDelay: `${d}s`, animationDuration: `${1.4 + (i % 3) * 0.4}s`, ...spot(starSpots[i]) } as React.CSSProperties}
        />
      ))}
      <span className="kk-login__sun" style={spot(layout.day.sun)} aria-hidden="true"><img src="/garden/d1/sky/sky_sun.webp" alt="" draggable={false} /></span>
      <span className="kk-login__moon" style={spot(layout.night.moon)} aria-hidden="true"><img src="/garden/d1/sky/sky_moon.webp" alt="" draggable={false} /></span>
      <Doodles list={night ? NIGHT_DOODLES : DAY_DOODLES} spots={doodleSpots} />
      <div className="kk-login__in">
        <div className="kk-login__yarn" style={spot(at.yarn)}>
          <img src="/garden/d1/night/yarn_less_ordinary.webp" alt={S.yarnAlt} width={1218} height={541} />
        </div>
        <div className="kk-login__stage">
          <div className="kk-login__gatewrap" style={spot(at.gate)} aria-hidden="true">
            <img className="kk-login__gate kk-login__gate--posts" src="/garden/d1/g_gate_kkotium_foil.webp" alt="" width={819} height={614} draggable={false} />
            <img className="kk-login__gate kk-login__gate--l" src="/garden/d1/g_gate_kkotium_foil.webp" alt="" draggable={false} />
            <img className="kk-login__gate kk-login__gate--r" src="/garden/d1/g_gate_kkotium_foil.webp" alt="" draggable={false} />
          </div>
          <div className="kk-login__slot" style={spot(at.win)}>
            {night ? (
              <form key={shake} className="kk-login__card" onSubmit={onSubmit} aria-label={S.nightTape}>
                <span className="kk-login__tape">{S.nightTape}</span>
                {body}
              </form>
            ) : (
              <form key={shake} className="gd-win" onSubmit={onSubmit} aria-label={S.windowTitle}>
                <div className="gd-win__bar">
                  <span className="gd-win__lights" aria-hidden="true"><i /><i /><i /></span>
                  <span className="gd-win__title">{S.windowTitle}</span>
                </div>
                {body}
              </form>
            )}
            <div ref={keyRef} className="kk-login__key" aria-hidden="true">
              <img key={shake} className="kk-login__keyimg" src="/garden/d1/sky/key.webp" alt="" width={62} height={85} draggable={false} />
            </div>
          </div>
        </div>
        <p className="kk-login__quote" style={spot(at.quote)}>{quote}</p>
      </div>
      </div>
    </div>
  );
}
