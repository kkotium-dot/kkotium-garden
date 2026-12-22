// The one place to change the handwriting face (--font-hand).
//
// English: Jheri Curls (Kimberly Geswein), used under a personal-use licence
// (operator decision 2026-12-22). No Hangul glyphs.
// Korean: empty slot. When the operator uploads a face, put the file in
// public/fonts/ and set HAND_KO_URL. Nothing else changes.
//
// next/font only accepts literals, so the English face is written out here
// twice: the src below (screen) and HAND_LATIN_URL (canvas). Swap both.
import localFont from 'next/font/local';

export const handFont = localFont({
  src: '../../../public/fonts/jheri-curls.ttf',
  weight: '400',
  style: 'normal',
  display: 'swap',
  variable: '--font-hand',
  // 'KK Hand KO' is the Korean slot; it is skipped while HAND_KO_URL is null.
  fallback: ['KK Hand KO', 'Sacramento', 'cursive'],
});

export const HAND_LATIN_URL = '/fonts/jheri-curls.ttf';

/** Korean handwriting file, e.g. '/fonts/my-hand-ko.ttf'. */
export const HAND_KO_URL = null as string | null;

export const HAND_KO_FAMILY = 'KK Hand KO';

/** @font-face for the Korean slot; empty while there is no file. */
export const handKoFontFaceCss = HAND_KO_URL
  ? `@font-face{font-family:'${HAND_KO_FAMILY}';src:url('${HAND_KO_URL}');font-display:swap;unicode-range:U+1100-11FF,U+3130-318F,U+AC00-D7A3;}`
  : '';
