'use client';
// src/lib/garden/useGardenQuote.ts
// QUOTE-ROTATION (2026-12-14) — client hook for the agreed slot (garden arch,
// login card). First render = fallback (#427); after mount the KST-date quote,
// and it follows <html data-theme> changes from the day/night switch.

import { useEffect, useState } from 'react';
import { GARDEN_QUOTE_FALLBACK, GardenTheme, type GardenQuoteInput, currentGardenTheme, pickGardenQuote } from './garden-quotes';

export type GardenQuoteState = Omit<GardenQuoteInput, 'now' | 'theme'>;

export function useGardenQuote(state: GardenQuoteState = {}): string {
  const [theme, setTheme] = useState<GardenTheme | null>(null);
  const [text, setText] = useState(GARDEN_QUOTE_FALLBACK);

  useEffect(() => {
    setTheme(currentGardenTheme());
    const obs = new MutationObserver(() => setTheme(currentGardenTheme()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  // One stable key for the signal values, so the effect reruns only when one changes.
  const key = JSON.stringify(state);
  useEffect(() => {
    if (theme === null) return;
    setText(pickGardenQuote({ now: new Date(), theme, ...(JSON.parse(key) as GardenQuoteState) }).text);
  }, [theme, key]);

  return text;
}
