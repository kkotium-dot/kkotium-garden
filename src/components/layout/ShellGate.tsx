'use client';
// SEC-LOGIN (2026-12-14, #434) — the shell (header, tab bar, banners) polls
// APIs; on /login those calls answer 401 before sign-in. Render nothing there.

import { usePathname } from 'next/navigation';

export default function ShellGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === '/login') return null;
  return <>{children}</>;
}
