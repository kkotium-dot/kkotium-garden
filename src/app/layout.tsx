import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Cormorant_SC, Special_Elite } from "next/font/google";
import "./globals.css";

// #132 brand DISPLAY font — Cafe24 Ssurround (free for commercial use, Cafe24
// official). Self-hosted via next/font/local for Vercel reliability (no CDN
// runtime dependency) + automatic CLS-safe fallback metrics. Exposes the
// `--font-brand` CSS variable (the Tailwind `display` token reads it). BODY/
// DATA stay Pretendard — this face is applied to titles/headings only.
// NOTE: the variable is `--font-brand`, NOT `--font-display`: the latter is
// already owned by the published detail-page preset renderer (Noto Serif KR,
// globals.css). Reusing it would regress published product detail pages.
const cafe24Ssurround = localFont({
  src: "./fonts/Cafe24Ssurround.woff2",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-brand",
  fallback: ["Pretendard", "-apple-system", "sans-serif"],
});
// Hand face: Jheri Curls (Kimberly Geswein), 2026-12-22, replaces Olivia Hand.
// The operator uses it under a personal-use licence (decision 2026-12-22).
// English only, no Hangul: never use it for Korean. Exposes --font-hand
// (consumed by --gd-font-hand / font-hand).
const jheriCurls = localFont({
  src: "../../public/fonts/jheri-curls.ttf",
  weight: "400",
  style: "normal",
  display: "swap",
  variable: "--font-hand",
  fallback: ["Sacramento", "cursive"],
});
// D1 P4.7: receipt cards. Cormorant SC = card title and cell names, Special
// Elite = typewriter values and list lines (both free, Google Fonts).
const cormorantSc = Cormorant_SC({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
  variable: "--font-cormorant-sc",
});
const specialElite = Special_Elite({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  variable: "--font-special-elite",
});
import Header from "@/components/layout/Header";
import MobileTabBar from "@/components/layout/MobileTabBar";
import ToastProvider from "@/components/providers/ToastProvider";
import NewVersionBanner from "@/components/layout/NewVersionBanner";
import GardenPageTitle from "@/components/garden-shell/GardenPageTitle";
import ShellGate from "@/components/layout/ShellGate";

// P4.1: verse band flower doodle (Main15 VERSE), drawn in SVG.
function VerseDoodle({ rotate }: { rotate: number }) {
  return (
    <svg width="22" height="22" viewBox="0 0 40 40" style={{ transform: `rotate(${rotate}deg)`, flexShrink: 0 }} aria-hidden="true">
      <g fill="none" stroke="var(--gd-red)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 17c-2-6-9-8-10-3s5 6 10 3c-6 1-11 6-7 9s7-3 7-9c1 6 5 11 8 8s-2-8-8-8c6-1 11-5 8-8s-8 2-8 8z" />
        <circle cx="20" cy="17.5" r="2.2" />
      </g>
    </svg>
  );
}

export const metadata: Metadata = {
  title: "꽃틔움 가든 - 상품 관리 시스템",
  description: "네이버 스마트스토어 상품 관리 및 AI 최적화 시스템",
};

// Phase 2-MOBILE-1: enable mobile viewport so the layout follows the device
// width instead of defaulting to a desktop fallback. maximumScale=5 keeps
// the page zoom-friendly per WCAG 1.4.4.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: the pre-paint script sets data-decor / data-palette
    // on <html> before hydration (from localStorage) — intended theme-flash pattern.
    <html lang="ko" className={`${cafe24Ssurround.variable} ${jheriCurls.variable} ${cormorantSc.variable} ${specialElite.variable}`} suppressHydrationWarning>
      <head>
        <link href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css" rel="stylesheet" />
        {/* Noto Serif KR = concept-preset display font (--font-display). Used by
            the detail-page preset renderer only; body stays Pretendard. */}
        <link href="https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@300;400;500;600&display=swap" rel="stylesheet" />
        {/* D1 Phase 1 — Plex Mono (menu/numbers), Pinyon Script, Playfair italic,
            Sacramento (hand fallback). Consumed via --gd-font-* in globals.css. */}
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Pinyon+Script&family=Playfair+Display:ital,wght@1,500&family=Sacramento&display=swap" rel="stylesheet" />
        {/* Before first paint: saved day/night theme and --ui-scale. Saved
            decor/palette prefs are no longer applied (P4-VIEWPREF A, the view
            menu left the header in P4.3). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var e=document.documentElement;if(localStorage.getItem('kk-theme')==='night')e.setAttribute('data-theme','night');}catch(_){}var u=function(){var z=Math.min(1.35,Math.max(1,window.innerWidth/1600));document.documentElement.style.setProperty('--ui-scale',String(Math.round(z*1000)/1000));};u();window.addEventListener('resize',u);})();",
          }}
        />
      </head>
      <body
        className="font-pretendard antialiased"
        style={{
          // P4.1: Pretendard body via --font-body + NEUTRAL WHITE canvas.
          // --page-bg is the single reversible canvas token.
          fontFamily: 'var(--font-body)',
          background: 'var(--page-bg)',
          backgroundAttachment: 'fixed',
          minHeight: 'calc(100vh / var(--ui-scale, 1))',
        }}
      >
        <ToastProvider />
        <ShellGate><NewVersionBanner /></ShellGate>

        {/* Phase 2-MOBILE-1: Sidebar hidden under lg (≤1023px), MobileTabBar
            shown instead. Desktop layout unchanged.
            S2-A (#141): the shell tree is bounded to the viewport (h-screen +
            overflow:hidden) so <main> becomes the single scroll container.
            This lets fixed-viewport workspaces (the atelier) flex-fill with
            height:100% instead of a calc(100vh - 매직넘버) — no magic number to
            drift when the header/footer height changes. Normal pages still
            scroll inside <main>. Footer (SD-01) untouched. */}
        <div style={{ display: 'flex', height: 'calc(100vh / var(--ui-scale, 1))', overflow: 'hidden' }}>
          {/* D1 Phase 2: the left Sidebar is replaced by the top menu in Header
              (and MobileDrawer below lg). Sidebar.tsx is kept for rollback. */}
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>
            <ShellGate><Header /></ShellGate>
            <main style={{ flex: 1, minHeight: 0, overflowY: 'auto', background: 'transparent', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <ShellGate><GardenPageTitle /></ShellGate>
              {/* STUDIO_HEIGHT_INHERIT_FIX_2026-09-21 (#23 조사) — this div was
                  missing minHeight: 0. Inside a flex-column ancestor (main,
                  above), a flex item's default min-height is "auto", which
                  resolves to its CONTENT'S intrinsic height, not 0. That let
                  this div (and everything inside it, including AtelierShell's
                  height:100% tree) balloon to the full unclipped content
                  height (~2352px measured) instead of respecting main's
                  bounded flex-basis — collapsing the independent-scroll
                  columns S2-A (#141) was designed to give the atelier.
                  Concretely: AtelierShell's height:100% div can only shrink
                  to fit the viewport if EVERY ancestor flex item between it
                  and <main> also has minHeight: 0 — one missing link breaks
                  the whole chain, and this was that missing link. Root cause
                  confirmed via computed-style probe (asideCount clientHeight
                  jumped 2180px vs viewport 1064px) before this fix. Regular
                  (non-atelier) pages using normal <main> scroll are
                  unaffected — flex:1 + minHeight:0 on a scrolling child is
                  the standard, harmless pattern already used one level up. */}
              <div
                className="gd-work px-4 lg:px-8 pt-6 pb-8"
                style={{ flex: '1 0 auto', minWidth: 0 }}
              >
                {children}
              </div>
              {/* D1 P2.1 (2026-12-13): the verse footer now sits at the end of the
                  scroll content (in flow) instead of pinned under <main>. The
                  spacer below keeps it clear of MobileTabBar under lg. */}
              <div className="gd-cut gd-verse__cut" aria-hidden="true" />
              <footer className="gd-verse">
                <VerseDoodle rotate={-10} />
                <p>
                  I can do all things through Christ which strengtheneth me.<br />
                  Though thy beginning was small, yet thy latter end should greatly increase.
                </p>
                <VerseDoodle rotate={14} />
              </footer>
              <div className="lg:hidden" aria-hidden="true" style={{ height: 64, flexShrink: 0 }} />
            </main>
          </div>
        </div>
        {/* Phase 2-MOBILE-1: fixed bottom tab bar — only renders under lg. */}
        <ShellGate><MobileTabBar /></ShellGate>
      </body>
    </html>
  );
}
