// ThumbnailGalleryBoard — Studio Step 1 (썸네일 랩) store-thumbnail board.
//
// Design authority: docs/design/STUDIO_MASTER_PLAN_FINAL_2026-09-24.md §A
// (data authority + Step 1 implementation spec).
//
// Shows the images that will actually be published to Naver:
//   representative = product.mainImage
//   optional (<= 9) = resolveAdditionalImages(product)  (#64 single authority)
// Adaptive layout: Hero slot (flex 2) + Sub grid (flex 3); the Sub grid uses
// 2 columns for 1-4 optional images and 3 columns for 5-9.
// Actions: promote an optional image to representative (swap), reorder
// optional images, then save through the same PUT /api/products path that
// seed-planting uses (no new API). Nothing is sent to Naver from here.
//
// Single-responsibility: this component only reads/writes the gallery of one
// product; it takes productId as its only required input so it can be reused
// outside Studio.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Crown,
  ChevronLeft,
  ChevronRight,
  Save,
  RotateCcw,
  Loader2,
  ImageOff,
  ExternalLink,
  AlertTriangle,
  Check,
} from "lucide-react";
import StudioWindow from "@/components/studio/atelier/StudioWindow";
import strings from "@/lib/i18n/studio-strings.ko.json";
import {
  resolveAdditionalImages,
  NAVER_MAX_OPTIONAL_IMAGES,
} from "@/lib/products/gallery-images";
import { broadcastProductMutated } from "@/lib/events/product-mutated";

const s = strings.gallery;
const MAX_TOTAL = NAVER_MAX_OPTIONAL_IMAGES + 1;
const RECOMMENDED_PX = 1000;

interface GalleryState {
  main: string;
  extras: string[];
}

interface ImageMeta {
  w: number;
  h: number;
}

export interface ThumbnailGalleryBoardProps {
  productId: string;
  /** Called after a successful save (e.g. to refresh sibling views). */
  onSaved?: () => void;
}

function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

export default function ThumbnailGalleryBoard({ productId, onSaved }: ThumbnailGalleryBoardProps) {
  const [original, setOriginal] = useState<GalleryState | null>(null);
  const [draft, setDraft] = useState<GalleryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error">("idle");
  const [meta, setMeta] = useState<Record<string, ImageMeta>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch(`/api/products/${encodeURIComponent(productId)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const p = json.product ?? json.data ?? json;
      const next: GalleryState = {
        main: typeof p?.mainImage === "string" ? p.mainImage : "",
        extras: resolveAdditionalImages(p),
      };
      setOriginal(next);
      setDraft(next);
      setSaveState("idle");
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = useMemo(() => {
    if (!original || !draft) return false;
    return original.main !== draft.main || original.extras.join("\n") !== draft.extras.join("\n");
  }, [original, draft]);

  // Which cut is shown large. Viewing only: it never changes the draft.
  const [viewing, setViewing] = useState<string | null>(null);
  const cuts = draft ? [...(draft.main ? [draft.main] : []), ...draft.extras] : [];
  const shown = viewing && cuts.includes(viewing) ? viewing : cuts[0];
  const cutLabel = (url: string) =>
    draft && url === draft.main ? s.hero : fmt(s.extra, { n: (draft?.extras.indexOf(url) ?? 0) + 1 });

  const total = draft ? (draft.main ? 1 : 0) + draft.extras.length : 0;

  const promote = (index: number) => {
    setDraft((d) => {
      if (!d) return d;
      const picked = d.extras[index];
      const rest = d.extras.filter((_, i) => i !== index);
      // The previous representative moves to the first optional slot so it
      // is never lost by a promote.
      const extras = d.main ? [d.main, ...rest] : rest;
      return { main: picked, extras: extras.slice(0, NAVER_MAX_OPTIONAL_IMAGES) };
    });
    setSaveState("idle");
  };

  const move = (index: number, delta: -1 | 1) => {
    setDraft((d) => {
      if (!d) return d;
      const target = index + delta;
      if (target < 0 || target >= d.extras.length) return d;
      const extras = [...d.extras];
      [extras[index], extras[target]] = [extras[target], extras[index]];
      return { ...d, extras };
    });
    setSaveState("idle");
  };

  const save = async () => {
    if (!draft || !dirty) return;
    setSaving(true);
    setSaveState("idle");
    try {
      const res = await fetch("/api/products", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: productId, mainImage: draft.main, images: draft.extras }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "save failed");
      setOriginal(draft);
      setSaveState("saved");
      broadcastProductMutated(productId, "gallery");
      onSaved?.();
    } catch {
      setSaveState("error");
    } finally {
      setSaving(false);
    }
  };

  const recordMeta = (url: string, el: HTMLImageElement) => {
    const w = el.naturalWidth;
    const h = el.naturalHeight;
    if (!w || !h) return;
    setMeta((m) => (m[url] ? m : { ...m, [url]: { w, h } }));
  };

  const seedHref = `/products/new?edit=${encodeURIComponent(productId)}&focus=image`;

  return (
    <>
      <StudioWindow title={s.title}>
        <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", padding: "10px 16px", borderBottom: "1px solid var(--gd-pink-mid)" }}>
          <p style={{ margin: 0, fontSize: 12.5, color: "var(--gd-ink-62)", wordBreak: "keep-all" }}>{s.subtitle}</p>
          <span className="gd-tag">{fmt(s.count, { n: total, max: MAX_TOTAL })}</span>
        </header>

        {loading && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--gd-ink-62)", fontSize: 13, padding: "24px 16px" }}>
            <Loader2 size={16} className="animate-spin" /> {s.loading}
          </div>
        )}

        {!loading && loadError && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--gd-red)", padding: 16 }}>
            <AlertTriangle size={16} /> {s.loadError}
          </div>
        )}

        {!loading && !loadError && draft && total === 0 && (
          <div style={{ textAlign: "center", padding: "28px 12px", color: "var(--gd-ink-62)" }}>
            <ImageOff size={32} color="var(--gd-pink)" />
            <p style={{ margin: "8px 0 2px", fontSize: 14, fontWeight: 700, color: "var(--gd-ink)" }}>{s.empty}</p>
            <p style={{ margin: "0 0 12px", fontSize: 13, wordBreak: "keep-all" }}>{s.emptyHint}</p>
            <SeedLink href={seedHref} />
          </div>
        )}

        {!loading && !loadError && draft && total > 0 && (
          <>
            <div className="gd-studio-pv">
              <div className="gd-studio-pv__side">
                {cuts.map((url) => (
                  <button key={url} type="button" aria-pressed={url === shown} onClick={() => setViewing(url)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" />
                    <span>{cutLabel(url)}</span>
                  </button>
                ))}
              </div>
              <div className="gd-studio-pv__main">
                <div>
                  {shown ? (
                    <Tile key={shown} url={shown} hero={shown === draft.main} meta={meta[shown]} onLoad={recordMeta} label={cutLabel(shown)} />
                  ) : (
                    <EmptyTile text={s.empty} />
                  )}
                </div>
              </div>
            </div>

            {draft.extras.length === 0 ? (
              <div style={{ padding: "18px 12px", textAlign: "center", color: "var(--gd-ink-62)", fontSize: 13 }}>
                <p style={{ margin: "0 0 10px" }}>{s.noExtras}</p>
                <SeedLink href={seedHref} />
              </div>
            ) : (
              <div className="gd-studio-film">
                {draft.extras.map((url, i) => (
                  <Tile
                    key={url}
                    url={url}
                    meta={meta[url]}
                    onLoad={recordMeta}
                    label={fmt(s.extra, { n: i + 1 })}
                    actions={
                      <>
                        <IconBtn title={s.moveLeft} disabled={i === 0} onClick={() => move(i, -1)}>
                          <ChevronLeft size={14} />
                        </IconBtn>
                        <button
                          type="button"
                          onClick={() => promote(i)}
                          style={{ ...secondaryBtn(false), flex: 1, justifyContent: "center", gap: 3, padding: "5px 4px", fontSize: 11.5, whiteSpace: "nowrap" }}
                        >
                          <Crown size={12} /> {s.setMain}
                        </button>
                        <IconBtn title={s.moveRight} disabled={i === draft.extras.length - 1} onClick={() => move(i, 1)}>
                          <ChevronRight size={14} />
                        </IconBtn>
                      </>
                    }
                  />
                ))}
              </div>
            )}
          </>
        )}
      </StudioWindow>

      {!loading && !loadError && draft && total > 0 && (
        <footer className="gd-studio-cut" style={{ position: "relative", justifyContent: "space-between" }}>
          <span style={{ fontSize: 13, color: saveState === "error" ? "var(--gd-red)" : "var(--gd-ink-62)", display: "inline-flex", alignItems: "center", gap: 6 }}>
            {saveState === "saved" && <><Check size={14} color="var(--gd-ink)" /> {s.saved}</>}
            {saveState === "error" && <><AlertTriangle size={14} /> {s.saveError}</>}
            {saveState === "idle" && dirty && s.dirty}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => { setDraft(original); setSaveState("idle"); }}
              style={secondaryBtn(!dirty || saving)}
            >
              <RotateCcw size={14} /> {s.reset}
            </button>
            <button type="button" disabled={!dirty || saving} onClick={() => void save()} style={primaryBtn(!dirty || saving)}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {saving ? s.saving : s.save}
            </button>
          </div>
        </footer>
      )}
    </>
  );
}

// ── Subcomponents ─────────────────────────────────────────────────────────

function Tile({
  url,
  hero,
  meta,
  onLoad,
  label,
  actions,
}: {
  url: string;
  hero?: boolean;
  meta?: ImageMeta;
  onLoad: (url: string, el: HTMLImageElement) => void;
  label: string;
  actions?: React.ReactNode;
}) {
  const notSquare = meta ? Math.abs(meta.w - meta.h) / Math.max(meta.w, meta.h) > 0.02 : false;
  const lowRes = meta ? Math.min(meta.w, meta.h) < RECOMMENDED_PX : false;
  return (
    <div
      style={{
        overflow: "hidden",
        background: "var(--gd-paper)",
        border: hero ? "2px solid var(--gd-red)" : "var(--gd-line)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div style={{ position: "relative", aspectRatio: "1 / 1", background: "var(--gd-win-stripe)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={label}
          onLoad={(e) => onLoad(url, e.currentTarget)}
          style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
        />
        <span
          style={{
            position: "absolute",
            top: 8,
            left: 8,
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            fontSize: hero ? 12 : 11,
            fontWeight: 800,
            padding: hero ? "4px 9px" : "3px 7px",
            borderRadius: 999,
            background: hero ? "var(--gd-red)" : "var(--gd-ink)",
            color: "#fff",
          }}
        >
          {hero && <Crown size={12} />} {label}
        </span>
        {(notSquare || lowRes) && (
          <span style={{ position: "absolute", bottom: 6, left: 6, right: 6, display: "flex", flexWrap: "wrap", gap: 4 }}>
            {notSquare && <Warn text={s.notSquare} />}
            {lowRes && meta && <Warn text={fmt(s.lowRes, { w: Math.min(meta.w, meta.h) })} />}
          </span>
        )}
      </div>
      {actions && <div style={{ display: "flex", alignItems: "center", gap: 4, padding: 6 }}>{actions}</div>}
    </div>
  );
}

function Warn({ text }: { text: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 3,
        fontSize: 11,
        fontWeight: 700,
        padding: "2px 6px",
        background: "var(--gd-paper)",
        color: "var(--gd-red)",
        border: "1px dashed var(--gd-red)",
      }}
    >
      <AlertTriangle size={10} /> {text}
    </span>
  );
}

function EmptyTile({ text }: { text: string }) {
  return (
    <div
      style={{
        aspectRatio: "1 / 1",
        border: "1px dashed var(--gd-ink)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "var(--gd-ink-62)",
        fontSize: 13,
      }}
    >
      {text}
    </div>
  );
}

function IconBtn({ title, disabled, onClick, children }: { title: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        width: 28,
        height: 28,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 14,
        border: "var(--gd-line)",
        background: "var(--gd-paper)",
        color: "var(--gd-ink)",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.35 : 1,
      }}
    >
      {children}
    </button>
  );
}

function SeedLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 13,
        fontWeight: 700,
        color: "var(--gd-red)",
        textDecoration: "none",
      }}
    >
      <ExternalLink size={13} /> {s.addInSeed}
    </a>
  );
}

function primaryBtn(disabled: boolean): React.CSSProperties {
  return {
    ...secondaryBtn(disabled),
    border: "1px solid var(--gd-red)",
    background: "var(--gd-red)",
    color: "#fff",
  };
}

function secondaryBtn(disabled: boolean): React.CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 13,
    fontWeight: 600,
    padding: "8px 14px",
    borderRadius: 19,
    border: "var(--gd-line)",
    background: "var(--gd-paper)",
    color: "var(--gd-ink)",
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.45 : 1,
  };
}
