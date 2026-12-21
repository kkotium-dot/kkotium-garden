// src/lib/store-image/render-canvas.ts
// Store image maker v1: draws one product into a canvas for a Kakao format.
// Browser only. Frame and data mapping only; styling is intentionally minimal
// until the board v7 #kakao look is approved.
import {
  STORE_IMAGE_FORMATS,
  formatWon,
  proxiedImageUrl,
  wrapLines,
  type StoreImageFormatKey,
  type StoreImageProduct,
} from './formats';

const PAPER = '#FFFFFF';
const INK = '#1A1A1A';
const RED = '#E62310';
const PINK = '#FFC2E3';
const FONT = 'Pretendard, "Apple SD Gothic Neo", sans-serif';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = proxiedImageUrl(url);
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

function drawText(
  x: CanvasRenderingContext2D,
  p: StoreImageProduct,
  box: { x: number; y: number; w: number; h: number },
  size: { name: number; price: number },
  align: CanvasTextAlign,
) {
  x.textAlign = align;
  x.textBaseline = 'alphabetic';
  x.fillStyle = INK;
  x.font = `600 ${size.name}px ${FONT}`;
  const lines = wrapLines((s) => x.measureText(s).width, p.name, box.w, 2);
  const lineH = Math.round(size.name * 1.35);
  const priceFont = `700 ${size.price}px ${FONT}`;
  const total = lines.length * lineH + 12 + size.price;
  let y = box.y + Math.max(size.name, (box.h - total) / 2 + size.name);
  const ax = align === 'center' ? box.x + box.w / 2 : box.x;
  for (const ln of lines) {
    x.fillText(ln, ax, y);
    y += lineH;
  }
  x.font = priceFont;
  x.fillStyle = RED;
  x.fillText(formatWon(p.salePrice), ax, y + 4 + size.price * 0.8);
}

export async function renderStoreImage(
  canvas: HTMLCanvasElement,
  p: StoreImageProduct,
  key: StoreImageFormatKey,
): Promise<void> {
  const f = STORE_IMAGE_FORMATS[key];
  canvas.width = f.width;
  canvas.height = f.height;
  const x = canvas.getContext('2d');
  if (!x) throw new Error('no canvas context');
  await document.fonts?.ready;
  x.fillStyle = PAPER;
  x.fillRect(0, 0, f.width, f.height);

  let img: HTMLImageElement | null = null;
  try {
    img = await loadImage(p.imageUrl);
  } catch {
    img = null;
  }

  const pad = 32;
  if (key === 'carousel') {
    const side = f.height;
    if (img) drawCover(x, img, 0, 0, side, side);
    else { x.fillStyle = PINK; x.fillRect(0, 0, side, side); }
    drawText(x, p, { x: side + pad, y: pad, w: f.width - side - pad * 2, h: f.height - pad * 2 }, { name: 34, price: 40 }, 'left');
  } else {
    const imgH = key === 'wide' ? 420 : 560;
    if (img) drawCover(x, img, 0, 0, f.width, imgH);
    else { x.fillStyle = PINK; x.fillRect(0, 0, f.width, imgH); }
    drawText(x, p, { x: pad, y: imgH + 8, w: f.width - pad * 2, h: f.height - imgH - 16 }, { name: key === 'wide' ? 32 : 36, price: key === 'wide' ? 38 : 44 }, 'center');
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
