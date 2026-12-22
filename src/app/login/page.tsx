// src/app/login/page.tsx
// SEC-LOGIN (#434) screen, P4.5 redesign (board v4 DAY A + NIGHT).
// The server decides day or night from the KST clock (19:00-05:59 = night)
// so the first render needs no clock on the client (#427); a saved kk-theme
// on the device wins after mount (LoginScreen).

import LoginScreen from './LoginScreen';

export const dynamic = 'force-dynamic';

function kstNightNow(): boolean {
  const h = new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCHours();
  return h >= 19 || h < 6;
}

export default function LoginPage({ searchParams }: { searchParams: { test?: string } }) {
  return <LoginScreen initialNight={kstNightNow()} testMode={searchParams.test === '1'} />;
}
