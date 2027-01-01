"use client";

import { Component, type ReactNode } from "react";
import { SurfaceButton } from "./button";

export function ViewLoading() {
  return <div aria-live="polite" data-view-loading="" className="flex min-h-20 flex-1 items-center justify-center p-4 text-xs text-[var(--text-secondary)]">
    Loading view…
  </div>;
}

// A failed optional view must leave the current workspace and the
// surrounding navigation alive. Reloading discards unsaved sample work.
type Props = { children: ReactNode; back: () => void; download?: () => void };

export class ViewBoundary extends Component<Props> {
  state = { unavailable: false };
  static getDerivedStateFromError() {
    return { unavailable: true };
  }
  render() {
    if (!this.state.unavailable) return this.props.children;
    const { back, download } = this.props;
    return <section role="alert" className="m-auto flex max-w-sm flex-col gap-3 p-5 text-sm">
      <strong>Couldn’t open this view</strong>
      <p className="text-[var(--text-secondary)]">
        {download ? "You can keep working on the map or download the current model." :
          "You can still open other sections from the sidebar."}
        {" "}Save your work before reloading this tab.
      </p>
      <div className="flex flex-wrap gap-2">
        <SurfaceButton surface="row" onClick={back}>{download ? "Back to map" : "Open studio"}</SurfaceButton>
        {download && <SurfaceButton surface="row" onClick={download}>Download model</SurfaceButton>}
      </div>
    </section>;
  }
}
