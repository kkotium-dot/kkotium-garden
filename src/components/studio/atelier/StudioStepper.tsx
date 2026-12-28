// StudioStepper — top step bar of the flower studio:
//   썸네일 랩 -> 상세 캔버스 -> 씨앗심기로 전송
//
// #131 — sourcing is OUT of Studio scope; assets are already loaded here, so
// the journey starts at thumbnail production, not sourcing.
//
// Controlled component: the page owns the active step. Pure layout — no card
// logic lives here. Three equal cells so nothing is cut off at 390px.

"use client";

import strings from "@/lib/i18n/studio-strings.ko.json";

export type AtelierStepKey = "thumbnail" | "detail" | "seo" | "publish";

export interface StudioStepperProps {
  active: AtelierStepKey;
  onChange: (step: AtelierStepKey) => void;
}

// STUDIO_3STEP_2026-09-24 (owner-approved): SEO booster absorbed into the
// detail step; seed-planting owns SEO. "seo" key kept for legacy code only.
const STEP_ORDER: AtelierStepKey[] = ["thumbnail", "detail", "publish"];

export default function StudioStepper({ active, onChange }: StudioStepperProps) {
  const s = strings.atelier.steps;
  const hint: Record<AtelierStepKey, string> = {
    thumbnail: s.thumbnailHint,
    detail: s.detailHint,
    seo: s.seoHint,
    publish: s.publishHint,
  };

  return (
    <nav aria-label={strings.page.title} className="gd-studio-steps">
      {STEP_ORDER.map((key, idx) => (
        <button
          key={key}
          type="button"
          aria-current={key === active ? "step" : undefined}
          onClick={() => onChange(key)}
          className={`gd-studio-stp${key === active ? " is-now" : ""}`}
        >
          <span>{idx + 1}. {s[key]}</span>
          <small>{hint[key]}</small>
        </button>
      ))}
    </nav>
  );
}
