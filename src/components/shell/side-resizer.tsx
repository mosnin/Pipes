"use client";

import { useRef } from "react";

export function SideResizer({ width, change }: { width: number; change: (width: number) => void }) {
  const origin = useRef<{ x: number; width: number } | null>(null);
  const resize = (n: number) => change(Math.round(Math.max(204, Math.min(360, n))));
  return <div className="fabric-resizer" role="separator" aria-label="Resize sidebar" aria-orientation="vertical"
    tabIndex={0} aria-valuemin={204} aria-valuemax={360} aria-valuenow={width}
    onPointerDown={(e) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.focus();
      origin.current = { x: e.clientX, width };
    }}
    onPointerMove={(e) => {
      if (!origin.current) return;
      const n = origin.current.width + e.clientX - origin.current.x;
      resize([232, 264, 320].find((value) => Math.abs(value - n) < 4) ?? n);
    }}
    onLostPointerCapture={() => { origin.current = null; }}
    onDoubleClick={() => resize(232)}
    onKeyDown={(e) => {
      const amount = e.shiftKey ? 32 : 8;
      const next = ({ ArrowLeft: width - amount, ArrowRight: width + amount, Home: 204, End: 360,
        Escape: origin.current?.width, Enter: 232 } as Record<string, number | undefined>)[e.key];
      if (next != null) {
        e.preventDefault();
        if (e.key === "Escape") origin.current = null;
        resize(next);
      }
    }} />;
}
