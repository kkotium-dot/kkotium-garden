// AtelierShell — C-STUDIO-UX (2026-06-23) · Stage2 S2-A (2026-06-24).
// Container for the flower studio (/studio). D2-PLAN stage 3 (2026-12-29):
// the whole page scrolls, like seed planting. Step bar + product picker on top,
// then the work column (8) and the info column (4), stacked below 1024px.

"use client";

import { ReactNode, useState } from "react";

export interface AtelierSidebarTab {
  /** Stable key (English) used for selection state. */
  key: string;
  /** Korean surface label shown under the icon (창고 / 배양실 / 일지). */
  label: string;
  /** Lucide icon element (no emoji — #3-1). */
  icon: ReactNode;
  /** Panel body for this tab. */
  content: ReactNode;
}

export interface AtelierShellProps {
  /** Optional page header above the step bar. */
  header?: ReactNode;
  /** Step bar, first row. */
  stepper: ReactNode;
  /** Product picker, same row as the step bar. */
  picker: ReactNode;
  /** Legacy tool tabs (창고/배양실/일지); empty while the legacy studio is hidden. */
  sidebarTabs: AtelierSidebarTab[];
  /** Center pane — 개화 작업대 (preview + step cards). */
  workspace: ReactNode;
  /** Right rail — 검색 생장 관제탑 (control tower). */
  tower: ReactNode;
  /** Optional summary bar under the work column (legacy surfaces only). */
  workspaceFloatingDock?: ReactNode;
}

// D2-PLAN stage 3: one page-scrolled layout (8:4 on desktop, stacked below
// 1024px). Every slot is mounted once. The tool tabs only exist while the
// legacy studio surfaces are switched on, and sit under the right column.
export default function AtelierShell({ header, stepper, picker, sidebarTabs, workspace, tower, workspaceFloatingDock }: AtelierShellProps) {
  const [activeKey, setActiveKey] = useState(sidebarTabs[0]?.key ?? "");
  const activeTab = sidebarTabs.find((t) => t.key === activeKey) ?? sidebarTabs[0];

  return (
    <div className="gd-studio">
      <div className="max-w-7xl mx-auto px-4 py-6">
        {header}
        <div className="gd-studio__top">
          {stepper}
          {picker}
        </div>
        <div className="gd-studio-grid">
          <div className="gd-studio-main">
            {workspace}
            {workspaceFloatingDock}
          </div>
          <aside className="gd-studio-side">
            {tower}
            {activeTab && (
              <div className="gd-studio-box" style={{ padding: 14 }}>
                <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                  {sidebarTabs.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveKey(tab.key)}
                      aria-pressed={tab.key === activeTab.key}
                      className={tab.key === activeTab.key ? "gd-btn gd-btn--red" : "gd-btn"}
                    >
                      {tab.icon} {tab.label}
                    </button>
                  ))}
                </div>
                {activeTab.content}
              </div>
            )}
          </aside>
        </div>
        <div className="gd-cut" aria-hidden="true" style={{ marginTop: 32 }} />
      </div>
    </div>
  );
}
