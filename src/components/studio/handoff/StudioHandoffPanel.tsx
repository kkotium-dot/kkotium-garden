'use client';
// src/components/studio/handoff/StudioHandoffPanel.tsx
//
// STUDIO_STEP_HANDOFF_2026-09-24 -- Studio final step "씨앗심기로 전송".
// Master plan §A (role split): seed-planting owns product data; the studio
// only produces assets. Step 1 already persists thumbnails through the same
// PUT /api/products path seed-planting uses, so this panel reports the TRUE
// saved state (read from the DB) instead of pretending to "send" anything.
// The detail-page transfer is shown as pending until the Step 2 rebuild ships.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, AlertCircle, Clock, ExternalLink, Loader2 } from 'lucide-react';
import strings from '@/lib/i18n/studio-strings.ko.json';
import StudioWindow from '@/components/studio/atelier/StudioWindow';
import { resolveAdditionalImages, NAVER_MAX_OPTIONAL_IMAGES } from '@/lib/products/gallery-images';
import { onProductMutated } from '@/lib/events/product-mutated';

const t = strings.atelier.handoff;

interface Props {
  productId: string;
  onGoThumbnail: () => void;
}

interface Snapshot {
  hasMain: boolean;
  extraCount: number;
}

export default function StudioHandoffPanel({ productId, onGoThumbnail }: Props) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(productId)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      const p = json.product ?? json.data ?? json;
      const hasMain = typeof p.mainImage === 'string' && p.mainImage.trim().length > 0;
      setSnap({ hasMain, extraCount: resolveAdditionalImages(p).length });
    } catch {
      setError(true);
    }
  }, [productId]);

  useEffect(() => {
    setSnap(null);
    void load();
    return onProductMutated((d) => {
      if (d.productId === productId) void load();
    });
  }, [productId, load]);

  const row = (icon: React.ReactNode, title: string, body: string) => (
    <div style={{
      display: 'flex', gap: 12, alignItems: 'flex-start', padding: '14px 16px',
      border: '1px solid var(--gd-pink-mid)', background: 'var(--gd-paper)',
    }}>
      <div style={{ flexShrink: 0, marginTop: 1 }}>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 13, fontWeight: 800, color: 'var(--gd-ink)' }}>{title}</p>
        <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--gd-ink-62)', lineHeight: 1.6 }}>{body}</p>
      </div>
    </div>
  );

  return (
    <StudioWindow title={t.title}>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '16px 18px' }}>
      <header>
        <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--gd-ink-62)' }}>{t.subtitle}</p>
      </header>

      {error ? (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--gd-red)' }}>{t.loadError}</p>
      ) : !snap ? (
        <p style={{ margin: 0, fontSize: 12, color: 'var(--gd-ink-62)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <Loader2 size={14} className="animate-spin" /> {t.loading}
        </p>
      ) : (
        <>
          {snap.hasMain
            ? row(<CheckCircle2 size={18} color="var(--gd-ink)" />, t.thumbDoneTitle,
                t.thumbDoneBody.replace('{n}', String(snap.extraCount)).replace('{max}', String(NAVER_MAX_OPTIONAL_IMAGES)))
            : row(<AlertCircle size={18} color="var(--gd-red)" />, t.thumbMissingTitle, t.thumbMissingBody)}
          {row(<Clock size={18} color="var(--gd-ink-62)" />, t.detailPendingTitle, t.detailPendingBody)}
        </>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {snap && !snap.hasMain && (
          <button
            type="button"
            onClick={onGoThumbnail}
            className="gd-btn"
          >
            {t.goThumbnail}
          </button>
        )}
        <Link
          href={`/products/new?edit=${encodeURIComponent(productId)}&focus=image`}
          className="gd-btn gd-btn--red"
          style={{ gap: 6, textDecoration: 'none' }}
        >
          <ExternalLink size={13} /> {t.openSeed}
        </Link>
      </div>
    </div>
    </StudioWindow>
  );
}
