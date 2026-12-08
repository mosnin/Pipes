import type { ReactNode } from "react";

/** The key to the map's marks: what each shape and line means. Colour never carries meaning alone. */
const MARKS: Array<{ label: string; glyph: ReactNode }> = [
  { label: "Person", glyph: <circle cx="7" cy="7" r="5" className="fill-ink" /> },
  { label: "Agent", glyph: <rect x="2.5" y="2.5" width="9" height="9" rx="2" className="fill-agent" /> },
  { label: "Stock", glyph: <rect x="1.5" y="3.5" width="11" height="7" rx="1.5" className="fill-card stroke-ink" strokeWidth="1.5" /> },
  { label: "Tool or mandate", glyph: <polygon points="7,1.5 12.5,7 7,12.5 1.5,7" className="fill-ink-4" /> },
  { label: "Claim", glyph: <polygon points="7,2 12,11 2,11" className="fill-ink-4" /> },
  { label: "App, team or system", glyph: <circle cx="7" cy="7" r="5" className="fill-card stroke-ink" strokeWidth="1.5" /> }
];

const LINES: Array<{ label: string; dash?: string; tone: string }> = [
  { label: "Work or information", tone: "stroke-ink-4" },
  { label: "Control", dash: "5 4", tone: "stroke-ink-4" },
  { label: "Evaluation", dash: "1.5 3", tone: "stroke-ink-4" },
  { label: "Loop: + same way, − opposite, ‖ delay", tone: "stroke-accent" }
];

export function MapLegend(): ReactNode {
  return (
    <ul aria-label="Key" className="t-caption flex flex-wrap gap-x-4 gap-y-1.5 border-t border-hairline px-4 py-3 text-ink-3">
      {MARKS.map((m) => (
        <li key={m.label} className="flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">{m.glyph}</svg>
          {m.label}
        </li>
      ))}
      {LINES.map((l) => (
        <li key={l.label} className="flex items-center gap-1.5">
          <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true">
            <path d="M1,7 L21,7" className={l.tone} strokeWidth="2" strokeDasharray={l.dash} strokeLinecap="round" />
          </svg>
          {l.label}
        </li>
      ))}
    </ul>
  );
}
