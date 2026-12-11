// src/components/studio/detail/DetailPreviewFrame.tsx
// Studio Step 2-B — renders the publish-builder detail HTML at a fixed device
// width (860 PC / 390 mobile) inside a sandboxed iframe, scaled down to fit the
// column. The iframe allows no scripts; same-origin is kept only so the parent
// can read the content height.

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const FRAME_HEAD =
  '<!doctype html><html><head><meta charset="utf-8"><base target="_blank">' +
  '<style>html,body{margin:0;padding:0;background:#fff;}' +
  "body{font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;}" +
  'img{display:inline-block;}</style></head><body>';
const FRAME_TAIL = '</body></html>';

export interface DetailPreviewFrameProps {
  html: string;
  width: number;
  label: string;
  /** Called with the applied scale (0-1] so the parent can explain it. */
  onScale?: (scale: number) => void;
}

export default function DetailPreviewFrame({ html, width, label, onScale }: DetailPreviewFrameProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [avail, setAvail] = useState(width);
  const [height, setHeight] = useState(600);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setAvail(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(1, avail > 0 ? avail / width : 1);
  useEffect(() => {
    onScale?.(scale);
  }, [scale, onScale]);

  const measure = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc?.body) return;
    setHeight(Math.max(120, doc.documentElement.scrollHeight));
  }, []);

  const onLoad = useCallback(() => {
    measure();
    const doc = frameRef.current?.contentDocument;
    doc?.querySelectorAll('img').forEach((img) => {
      if (!img.complete) {
        img.addEventListener('load', measure, { once: true });
        img.addEventListener('error', measure, { once: true });
      }
    });
  }, [measure]);

  return (
    <div ref={wrapRef} style={{ width: '100%', minWidth: 0 }}>
      <div
        style={{
          width: width * scale,
          height: height * scale,
          margin: '0 auto',
          overflow: 'hidden',
          border: '1px solid var(--color-border)',
          borderRadius: 8,
          background: '#fff',
        }}
      >
        <iframe
          ref={frameRef}
          title={label}
          sandbox="allow-same-origin allow-popups"
          srcDoc={FRAME_HEAD + html + FRAME_TAIL}
          onLoad={onLoad}
          style={{
            width,
            height,
            border: 'none',
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            display: 'block',
          }}
        />
      </div>
    </div>
  );
}
