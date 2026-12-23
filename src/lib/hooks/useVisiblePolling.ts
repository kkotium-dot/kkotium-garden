'use client';

import { useEffect } from 'react';
import { POLL_INTERVAL_MS } from '@/lib/polling';

/**
 * setInterval polling that stops while the tab is hidden. Runs once on mount and
 * once each time the tab becomes visible again, then every POLL_INTERVAL_MS.
 * Pass a stable callback (useCallback).
 */
export function useVisiblePolling(run: () => void): void {
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      clearInterval(id);
      id = undefined;
    };
    const sync = () => {
      stop();
      if (document.visibilityState !== 'visible') return;
      run();
      id = setInterval(run, POLL_INTERVAL_MS);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      stop();
    };
  }, [run]);
}
