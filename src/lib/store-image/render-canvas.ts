// src/lib/store-image/render-canvas.ts
// Store image maker: draws one product into a canvas for a Kakao format, in the
// look of concept board v8 #kakao (receipt ticket, pink paper with a card
// number, numbered square for the wide list), plus the three single images:
// wide list first cell, shipping notice ticket and tear-off coupon. The queue
// format is a receipt with three numbered waiting tickets. Browser only.
import { HAND_KO_FAMILY, HAND_KO_URL, HAND_LATIN_URL } from '@/lib/garden/fonts';
import {
  STORE_IMAGE_FORMATS,
  formatWon,
  proxiedImageUrl,
  wrapLines,
  isNoticeFormat,
  type NoticeFormatKey,
  type NoticeInput,
  type ProductFormatKey,
  type QueueRow,
  type StoreImageFormatKey,
  type StoreImageProduct,
} from './formats';

const WHITE = '#FFFFFF';
const INK = '#201010';
const RED = '#E62310';
const PINK = '#FFA2D7';
const PINK3 = '#FFF3F9';
// Board rule colour: 34% red mixed into the pink.
const DIVIDER = '#F6779F';

const PAPER_A = '/garden/d1/paper_a.webp';
const PAPER_B = '/garden/d1/paper_b.webp';
const PAPER_RED = '/garden/d1/red_paper.webp';
const PAPER_NIGHT = '/garden/d1/night_ink_paper_sm.webp';
const PAPER_CANVAS = '/garden/d1/paper_canvas_strip.webp';
const KEY_IMG = '/garden/d1/key.webp';
const PINK2 = '#FFC2E3';
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Cormorant+SC:wght@600&family=IBM+Plex+Mono:wght@600&family=Pinyon+Script&family=Special+Elite&family=Playfair+Display:ital,wght@1,500&display=swap';

const SERIF = '"Cormorant SC", serif';
const SCRIPT = '"Pinyon Script", cursive';
const TYPE = '"Special Elite", monospace';
const MONO = '"IBM Plex Mono", monospace';
const DISPLAY = `"KK Hand", "${HAND_KO_FAMILY}", "Pinyon Script"`;
const ITALIC = '"Playfair Display", serif';

// Canvas text does not trigger web font loading, so load everything up front.
let fontsPromise: Promise<void> | null = null;
function ensureFonts(): Promise<void> {
  fontsPromise ??= (async () => {
    await new Promise<void>((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = FONT_CSS;
      link.onload = () => resolve();
      link.onerror = () => resolve();
      document.head.appendChild(link);
    });
    // The Korean face comes from the @font-face the root layout adds.
    const hand = new FontFace('KK Hand', `url(${HAND_LATIN_URL})`);
    document.fonts.add(hand);
    await Promise.allSettled([
      hand.load(),
      ...(HAND_KO_URL ? [document.fonts.load(`30px "${HAND_KO_FAMILY}"`, '가')] : []),
      document.fonts.load(`600 30px ${SERIF}`),
      document.fonts.load(`30px ${SCRIPT}`),
      document.fonts.load(`20px ${TYPE}`),
      document.fonts.load(`600 20px ${MONO}`),
      document.fonts.load(`italic 500 20px ${ITALIC}`),
    ]);
  })();
  return fontsPromise;
}

/** Korean text uses the app body font (Pretendard is registered under it). */
function bodyFont(): string {
  return getComputedStyle(document.body).fontFamily || 'sans-serif';
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCover(x: CanvasRenderingContext2D, img: HTMLImageElement, dx: number, dy: number, dw: number, dh: number) {
  const s = Math.max(dw / img.naturalWidth, dh / img.naturalHeight);
  const sw = dw / s;
  const sh = dh / s;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = (img.naturalHeight - sh) / 2;
  x.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

type Ctx = CanvasRenderingContext2D;

/** Paper texture as the background of a box, or the plain pink when it fails. */
function paper(x: Ctx, img: HTMLImageElement | null, dx: number, dy: number, dw: number, dh: number) {
  if (img) drawCover(x, img, dx, dy, dw, dh);
  else { x.fillStyle = PINK; x.fillRect(dx, dy, dw, dh); }
}

/** Product photo on a pale pink box with a thin ink border. */
function photo(x: Ctx, img: HTMLImageElement | null, dx: number, dy: number, side: number) {
  x.fillStyle = PINK3;
  x.fillRect(dx, dy, side, side);
  if (img) drawCover(x, img, dx, dy, side, side);
  x.strokeStyle = INK;
  x.lineWidth = 2;
  x.strokeRect(dx, dy, side, side);
}

/** White mono label with an ink border, right- or left-aligned at (ax, y). */
function numberTag(x: Ctx, text: string, ax: number, y: number, size: number, align: 'left' | 'right') {
  x.font = `600 ${size}px ${MONO}`;
  const w = x.measureText(text).width + size;
  const h = Math.round(size * 1.6);
  const left = align === 'right' ? ax - w : ax;
  x.fillStyle = WHITE;
  x.fillRect(left, y, w, h);
  x.strokeStyle = INK;
  x.lineWidth = 2;
  x.strokeRect(left, y, w, h);
  x.fillStyle = RED;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, left + w / 2, y + h / 2 + 1);
  x.textBaseline = 'alphabetic';
}

/** Product name (up to maxLines); returns the baseline after the last line. */
function nameLines(x: Ctx, name: string, ax: number, y: number, maxW: number, size: number, maxLines: number): number {
  x.font = `700 ${size}px ${bodyFont()}`;
  x.fillStyle = INK;
  for (const ln of wrapLines((s) => x.measureText(s).width, name, maxW, maxLines)) {
    x.fillText(ln, ax, y);
    y += Math.round(size * 1.3);
  }
  return y;
}

/** Serif capitals with one red script initial, centred on cx. */
function header(x: Ctx, [before, initial, after]: [string, string, string], cx: number, y: number) {
  const parts: [string, string, string][] = [
    [before, `600 44px ${SERIF}`, INK],
    [initial, `64px ${SCRIPT}`, RED],
    [after, `600 44px ${SERIF}`, INK],
  ];
  const widths = parts.map(([t, f]) => { x.font = f; return x.measureText(t).width; });
  let hx = cx - widths.reduce((s, w) => s + w, 0) / 2;
  x.textAlign = 'left';
  parts.forEach(([t, f, c], i) => {
    x.font = f;
    x.fillStyle = c;
    x.fillText(t, hx, y);
    hx += widths[i];
  });
}

/** Round red number stamp centred on (cx, cy). */
function stamp(x: Ctx, cx: number, cy: number, number: number) {
  x.save();
  x.translate(cx, cy);
  x.rotate((12 * Math.PI) / 180);
  x.beginPath();
  x.arc(0, 0, 38, 0, Math.PI * 2);
  x.fillStyle = RED;
  x.fill();
  x.fillStyle = WHITE;
  x.textAlign = 'center';
  x.font = `600 18px ${MONO}`;
  x.fillText('NO.', 0, -4);
  x.fillText(String(number).padStart(2, '0'), 0, 18);
  x.restore();
}

/** 800x600: a tilted receipt ticket with the product on it, on the red paper. */
function drawWide(x: Ctx, p: StoreImageProduct, img: HTMLImageElement | null, a: HTMLImageElement | null, red: HTMLImageElement | null, number: number) {
  paper(x, red, 0, 0, 800, 600);
  x.save();
  x.translate(400, 300);
  x.rotate((-2 * Math.PI) / 180);
  x.translate(-360, -256);
  x.fillStyle = WHITE;
  x.fillRect(0, 0, 720, 512);
  x.strokeStyle = INK;
  x.lineWidth = 2;
  x.strokeRect(0, 0, 720, 512);

  paper(x, a, 16, 16, 688, 92);
  x.strokeRect(16, 16, 688, 92);
  header(x, ['NEW IN THE ', 'G', 'ARDEN'], 360, 78);

  photo(x, img, 32, 132, 348);

  x.textAlign = 'left';
  const rule = (y: number) => {
    x.fillStyle = DIVIDER;
    x.fillRect(412, y, 276, 2);
  };
  const end = nameLines(x, p.name, 412, 170, 276, 30, 4);
  rule(end - 12);
  x.font = `22px ${TYPE}`;
  x.fillStyle = INK;
  x.fillText('PRICE', 412, end + 24);
  x.font = `700 44px ${bodyFont()}`;
  x.fillStyle = RED;
  x.fillText(formatWon(p.salePrice), 412, end + 76);
  rule(end + 96);
  x.font = `20px ${TYPE}`;
  x.fillStyle = INK;
  x.fillText('FROM  KKOTIUM GARDEN', 412, 462);
  x.font = `48px ${SCRIPT}`;
  x.fillStyle = RED;
  x.textAlign = 'right';
  x.fillText('kkotium', 688, 500);

  stamp(x, 704, 8, number);
  x.restore();
}

/** 800x800: a receipt of three waiting-number tickets with tear lines between. */
function drawQueue(x: Ctx, rows: QueueRow[], a: HTMLImageElement | null, red: HTMLImageElement | null) {
  paper(x, red, 0, 0, 800, 800);
  x.fillStyle = WHITE;
  x.fillRect(40, 32, 720, 736);
  x.strokeStyle = INK;
  x.lineWidth = 2;
  x.strokeRect(40, 32, 720, 736);

  paper(x, a, 56, 48, 688, 92);
  x.strokeRect(56, 48, 688, 92);
  header(x, ['NEW IN THE ', 'G', 'ARDEN'], 400, 110);

  const top = 156;
  const h = 184;
  rows.forEach((row, i) => {
    const y = top + i * h;
    // Tear line above each ticket, with a notch punched out of both paper edges.
    x.save();
    x.setLineDash([12, 10]);
    x.strokeStyle = INK;
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(62, y);
    x.lineTo(738, y);
    x.stroke();
    x.restore();
    for (const [cx, from, to] of [[40, -Math.PI / 2, Math.PI / 2], [760, Math.PI / 2, -Math.PI / 2]] as const) {
      x.beginPath();
      x.arc(cx, y, 18, from, to);
      x.fillStyle = RED;
      x.fill();
      x.strokeStyle = INK;
      x.lineWidth = 2;
      x.stroke();
    }

    x.textAlign = 'center';
    x.font = `20px ${TYPE}`;
    x.fillStyle = INK;
    x.fillText('NO.', 156, y + 52);
    x.font = `600 84px ${MONO}`;
    x.fillStyle = RED;
    x.fillText(row.number, 156, y + 132);
    x.fillStyle = DIVIDER;
    x.fillRect(244, y + 28, 2, h - 56);

    x.textAlign = 'left';
    x.font = `${row.nameMissing ? 400 : 700} 30px ${bodyFont()}`;
    x.fillStyle = INK;
    const lines = wrapLines((s) => x.measureText(s).width, row.name, 440, 2);
    lines.forEach((ln, n) => x.fillText(ln, 276, y + (lines.length === 1 ? 76 : 58) + n * 40));
    x.font = `${row.priceMissing ? '400 26px' : '700 40px'} ${bodyFont()}`;
    x.fillStyle = row.priceMissing ? INK : RED;
    x.fillText(row.price, 276, y + 150);
  });

  x.fillStyle = INK;
  x.fillRect(56, top + rows.length * h, 688, 2);
  x.textAlign = 'left';
  x.font = `20px ${TYPE}`;
  x.fillText('FROM  KKOTIUM GARDEN', 64, 746);
  x.textAlign = 'right';
  x.font = `44px ${SCRIPT}`;
  x.fillStyle = RED;
  x.fillText('kkotium', 736, 752);
}

/** 800x400: pink paper, tilted photo, name, and the card number. */
function drawCarousel(x: Ctx, p: StoreImageProduct, img: HTMLImageElement | null, b: HTMLImageElement | null, number: number, total: number) {
  paper(x, b, 0, 0, 800, 400);
  x.save();
  x.translate(208, 200);
  x.rotate((-4 * Math.PI) / 180);
  photo(x, img, -152, -152, 304);
  x.restore();
  x.textAlign = 'left';
  x.font = `52px ${DISPLAY}, cursive`;
  x.fillStyle = RED;
  x.fillText('garden pick', 408, 120);
  const end = nameLines(x, p.name, 408, 178, 356, 34, 3);
  x.font = `32px ${TYPE}, ${bodyFont()}`;
  x.fillStyle = INK;
  x.fillText(formatWon(p.salePrice), 408, end + 16);
  numberTag(x, `${number}/${total}`, 776, 20, 24, 'right');
}

/** 800x800: the wide list square. Kakao writes the item text beside it. */
function drawListItem(x: Ctx, img: HTMLImageElement | null, b: HTMLImageElement | null, number: number) {
  paper(x, b, 0, 0, 800, 800);
  photo(x, img, 40, 40, 720);
  numberTag(x, String(number).padStart(2, '0'), 64, 64, 64, 'left');
}

/** 800x400: first cell of the wide list, night tone. */
function drawListHead(x: Ctx, night: HTMLImageElement | null) {
  if (night) drawCover(x, night, 0, 0, 800, 400);
  else { x.fillStyle = INK; x.fillRect(0, 0, 800, 400); }
  x.textAlign = 'center';
  x.font = `120px ${SCRIPT}`;
  x.fillStyle = PINK;
  x.fillText('Weekly', 400, 210);
  x.font = `italic 500 54px ${ITALIC}`;
  x.fillStyle = PINK2;
  x.fillText('garden picks', 400, 290);
}

/** 800x600: shipping notice as a receipt ticket ("ON ITS WAY"). */
function drawShipping(x: Ctx, v: NoticeInput, a: HTMLImageElement | null, b: HTMLImageElement | null) {
  paper(x, b, 0, 0, 800, 600);
  x.save();
  x.translate(400, 300);
  x.rotate((-3 * Math.PI) / 180);
  x.translate(-312, -216);
  x.fillStyle = WHITE;
  x.fillRect(0, 0, 624, 432);
  x.strokeStyle = INK;
  x.lineWidth = 2;
  x.strokeRect(0, 0, 624, 432);
  paper(x, a, 0, 0, 624, 112);
  x.strokeRect(0, 0, 624, 112);
  header(x, ['ON ITS ', 'W', 'AY'], 312, 76);

  const rows: [string, string][] = [
    ['ORDER', v.orderItem.trim()],
    ['SHIPPED', v.shippedOn.trim()],
    ['FROM', 'KKOTIUM GARDEN'],
    ['NOTE', 'handle with love'],
  ];
  rows.forEach(([label, value], i) => {
    const top = 112 + i * 80;
    if (i) {
      x.fillStyle = DIVIDER;
      x.fillRect(0, top, 624, 2);
    }
    x.font = `26px ${TYPE}`;
    x.fillStyle = INK;
    x.textAlign = 'left';
    x.fillText(label, 32, top + 49);
    x.font = `26px ${TYPE}, ${bodyFont()}`;
    x.textAlign = 'right';
    const [line = ''] = wrapLines((s) => x.measureText(s).width, value, 390, 1);
    x.fillText(line, 592, top + 49);
  });
  stamp(x, 616, 4, 1);
  x.restore();
}

/** 800x600: tear-off seed coupon on pink canvas paper. */
function drawCoupon(x: Ctx, v: NoticeInput, canvasPaper: HTMLImageElement | null, key: HTMLImageElement | null) {
  if (canvasPaper) drawCover(x, canvasPaper, 0, 0, 800, 600);
  else { x.fillStyle = PINK2; x.fillRect(0, 0, 800, 600); }

  // Ticket halves with a punched notch where they meet, over an ink drop shadow.
  const top = 132;
  const h = 336;
  const cut = 540;
  const half = (left: number, right: number, dy: number) => {
    x.beginPath();
    if (left < cut) {
      x.moveTo(left + 20, top + dy);
      x.lineTo(cut - 18, top + dy);
      x.arc(cut, top + dy, 18, Math.PI, Math.PI / 2, true);
      x.lineTo(cut, top + h - 18 + dy);
      x.arc(cut, top + h + dy, 18, -Math.PI / 2, Math.PI, true);
      x.lineTo(left + 20, top + h + dy);
      x.arcTo(left, top + h + dy, left, top + h - 20 + dy, 20);
      x.arcTo(left, top + dy, left + 20, top + dy, 20);
    } else {
      x.moveTo(cut + 18, top + dy);
      x.arcTo(right, top + dy, right, top + 20 + dy, 20);
      x.arcTo(right, top + h + dy, right - 20, top + h + dy, 20);
      x.lineTo(cut + 18, top + h + dy);
      x.arc(cut, top + h + dy, 18, 0, -Math.PI / 2, true);
      x.lineTo(cut, top + 18 + dy);
      x.arc(cut, top + dy, 18, Math.PI / 2, 0, true);
    }
    x.closePath();
  };
  for (const [fill, dy] of [[INK, 8], [RED, 0]] as const) {
    half(64, cut, dy);
    x.fillStyle = fill;
    x.fill();
  }
  for (const [fill, dy] of [[INK, 8], [PINK3, 0]] as const) {
    half(cut, 736, dy);
    x.fillStyle = fill;
    x.fill();
  }
  x.save();
  x.setLineDash([12, 10]);
  x.strokeStyle = INK;
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(cut, top + 22);
  x.lineTo(cut, top + h - 22);
  x.stroke();
  x.restore();

  x.textAlign = 'left';
  x.font = `600 24px ${MONO}`;
  x.fillStyle = PINK2;
  x.fillText('SEED COUPON', 104, 214);
  x.font = `112px ${DISPLAY}, cursive`;
  x.fillStyle = WHITE;
  x.fillText(`${Number(v.percent) || 0}% OFF`, 104, 344, 400);
  x.font = `24px ${TYPE}, ${bodyFont()}`;
  x.fillStyle = PINK2;
  x.fillText(v.period.trim(), 104, 412, 400);

  if (key) {
    const kh = 130;
    const kw = (kh * key.naturalWidth) / key.naturalHeight;
    x.drawImage(key, 638 - kw / 2, 188, kw, kh);
  }
  x.textAlign = 'center';
  x.font = `24px ${TYPE}`;
  x.fillStyle = INK;
  x.fillText('TEAR', 638, 368);
  x.fillText('HERE', 638, 398);
}

export type RenderJob =
  | { key: ProductFormatKey; product: StoreImageProduct; number: number; total: number }
  | { key: NoticeFormatKey; notice: NoticeInput }
  | { key: 'queue'; rows: QueueRow[] };

export async function renderStoreImage(canvas: HTMLCanvasElement, job: RenderJob): Promise<void> {
  const { key } = job;
  const f = STORE_IMAGE_FORMATS[key];
  const assets: Record<StoreImageFormatKey, string[]> = {
    wide: [PAPER_A, PAPER_RED],
    queue: [PAPER_A, PAPER_RED],
    carousel: [PAPER_B],
    listItem: [PAPER_B],
    listHead: [PAPER_NIGHT],
    shipping: [PAPER_A, PAPER_B],
    coupon: [PAPER_CANVAS, KEY_IMG],
  };
  const [[img, a, b]] = await Promise.all([
    Promise.all([
      'product' in job ? loadImage(proxiedImageUrl(job.product.imageUrl)) : Promise.resolve(null),
      ...assets[key].map(loadImage),
    ]),
    ensureFonts(),
  ]);
  // Size and draw after every await, so two renders never interleave on one canvas.
  canvas.width = f.width;
  canvas.height = f.height;
  const x = canvas.getContext('2d');
  if (!x) throw new Error('no canvas context');
  if (job.key === 'queue') {
    drawQueue(x, job.rows, a, b);
  } else if ('product' in job) {
    if (job.key === 'wide') drawWide(x, job.product, img, a, b, job.number);
    else if (job.key === 'carousel') drawCarousel(x, job.product, img, a, job.number, job.total);
    else drawListItem(x, img, a, job.number);
  } else if (isNoticeFormat(key)) {
    if (key === 'listHead') drawListHead(x, a);
    else if (key === 'shipping') drawShipping(x, job.notice, a, b);
    else drawCoupon(x, job.notice, a, b);
  }
}

export function saveCanvasPng(canvas: HTMLCanvasElement, fileName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) { reject(new Error('png failed')); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png');
  });
}
