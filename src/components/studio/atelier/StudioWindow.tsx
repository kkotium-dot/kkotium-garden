// Mac-style window used by the flower studio panels (.gd-win).

import type { ReactNode } from "react";

export default function StudioWindow({ title, label, children }: { title: string; label?: string; children: ReactNode }) {
  return (
    <section className="gd-win" aria-label={label ?? title} style={{ flexShrink: 0, minWidth: 0 }}>
      <div className="gd-win__bar">
        <span className="gd-win__lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <h2 className="gd-win__title" style={{ margin: 0 }}>{title}</h2>
      </div>
      {children}
    </section>
  );
}
