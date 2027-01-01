"use client";

import { createContext, useContext, useEffect, useState, type ReactNode, type RefObject } from "react";
import { SurfaceButton } from "@/components/ui/button";
import type { Assembly, Scope, Wire } from "@/domain/studio/assemble";
import { prettyUnit, type Report } from "@/domain/studio/evaluate";
import type { Study } from "@/domain/studio/study";
import type { Book, Measure, Part } from "@/domain/studio/format";
import { describe } from "@/domain/studio/projection";

export const MODES = ["Map", "Structure", "Schematic", "Matrix", "Feedback", "Balance", "States", "Behavior", "Checks", "Review", "Source"] as const;
export type Mode = typeof MODES[number] | "Wiring" | "Modes" | "Scale" | "Contracts" | "Library" | "Build" | "Capacity" | "Reliability" | "Architecture" | "Sweep" | "Sizing" | "Invariance" | "Adaptive" | "Joint" | "Signals" | "Stability" | "Calibration" | "Resilience" | "Schedules" | "Decisions" | "Experiment" | "Evidence" | "Impact" | "Interfaces" | "Watch" | "Scenarios" | "Contributions" | "Transition" | "Response" | "Placement" | "Timing" | "Sensitivity" | "Tuning" | "Continuous" | "Choice" | "Sharing" | "Origins";
export type Selection = { path: string; wire?: string };
// Reviewed analysis inputs belong to this local revision, never to the
// released system or the operator's authority. Recompute on every open.
export type HistoryInput = import("@/domain/studio/reach/record").Input;
export type WiringInput = {request:import("@/domain/studio/wiring/compile").Request;settings?:import("@/domain/studio/wiring/contingency").Spec};
export type Revision = { book: Book; release?: string; message?: string; historyInput?: HistoryInput; wiringInput?: WiringInput };
export type ScheduleSession={
  book:Book; input:import("@/domain/studio/study").StudyInput;
  previous?:import("@/domain/studio/schedules/run").ScheduleReport;
};
export type StudioState = {
  historyInput?: HistoryInput;
  wiringInput?: WiringInput;
  a: Assembly; scope: Scope; mode: Mode; selected: Selection; report?: Report; error: string;
  sensitivityTarget?: number; focusSensitivity: (target?: number) => void;
  timingPath: string; focusTiming: (path: string) => void;
  exercise: string; rehearse:(id:string) => void;
  session?:import("./library").Session;
  record?:import("@/domain/studio/release").StudyRecord;
  transition?: { book:Book; spec:import("@/domain/studio/contributions/model").Spec };
  keepTransition:(v?:StudioState["transition"])=>void;
  schedulePlan?:ScheduleSession; planSchedules:(session?:ScheduleSession)=>void;
  policy?: {book:Book; plan:import("@/domain/studio/choice/grid").Plan; key?:string; draft?:boolean};
  keepPolicy:(v:StudioState["policy"])=>void;
  policyTrial?: {book:Book; plan:import("@/domain/studio/continuous/model").Plan};
  keepPolicyTrial:(v:StudioState["policyTrial"])=>void;
  placement?: { book: Book; spec: import("@/domain/studio/placement/spec").Placement };
  keepPlacement: (v: StudioState["placement"]) => void;
  response?: import("./response").ResponseSession;
  reportResponse: (result?:import("./response").ResponseSession)=>void;
  decision?: import("@/domain/studio/decision/record").Session;
  decide: (record?:import("@/domain/studio/decision/record").Session)=>void;
  study?: Study; remember: (s?: Study, record?:import("@/domain/studio/release").StudyRecord) => void;
  dirty: boolean; saved?: string; reference?: Report; pin: (value?: Report) => void;
  step: number; time: number; seek: (step: number) => void;
  active: string; plot: (path: string) => void;
  edit: (path?: string, wire?: Wire) => void;
  change: (mode: Mode) => void; enter: (path: string, mode?: Mode) => void; select: (path: string, wire?: Wire) => void;
  update: (fn: () => Book, note?: string, view?: Mode, path?: string, historyInput?: HistoryInput) => boolean;
  load: (book: Book, release?: string, historyInput?: HistoryInput, wiringInput?: WiringInput) => void; notify: (text: string, issue?: boolean) => void;
  choose: (panel: "overview" | "outline" | "properties" | "levels") => void;
  levels: import("./levels/state").Levels;
  save: (path: string) => void; library: () => void;
};

export const StudioContext = createContext<StudioState | null>(null);
export function useStudio() {
  const state = useContext(StudioContext);
  if (!state) throw new Error("Missing system studio");
  return state;
}

export const terms: Record<Part["kind"], string> = {
  stock: "Stock", flow: "Flow", auxiliary: "Variable", constant: "Parameter",
  agent: "Decision", system: "System", cloud: "Source or sink"
};
export const readings: Record<Measure["reading"], string> = {
  end: "Final", minimum: "Minimum", maximum: "Maximum", mean: "Mean", change: "Change", integral: "Integral"
};
const normal = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 5 });
const short = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4, notation: "compact" });
export function number(x?: number, compact = false) {
  if (x === undefined || !isFinite(x)) return "–";
  if (!x || Math.abs(x) < 1e-12) return "0";
  if (Math.abs(x) < .001 || Math.abs(x) > 1e12) return x.toExponential(2);
  return (compact ? short : normal).format(x);
}
export function reading(x?: number, unit?: string, compact = false) {
  return [number(x, compact), prettyUnit(unit)].filter(Boolean).join(" ");
}
export function range(m: Measure, unit?: string) {
  if (m.min !== undefined && m.max !== undefined) return number(m.min) + " to " + reading(m.max, unit);
  if (m.max !== undefined) return "≤ " + reading(m.max, unit);
  if (m.min !== undefined) return "≥ " + reading(m.min, unit);
  return "Observe";
}
export function message(e: unknown) { return e instanceof Error ? e.message : "Check your inputs."; }
export function useSize(ref: RefObject<HTMLElement | null>, height = 560) {
  const [size, set] = useState({ w: 900, h: height });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width), h = Math.round(entry.contentRect.height);
      if (w && h) set((old) => old.w === w && old.h === h ? old : { w, h });
    });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export function Tool({ title, onClick, children, pressed, disabled }: {
  title: string; onClick: () => void; children: ReactNode; pressed?: boolean; disabled?: boolean;
}) {
  return <SurfaceButton surface="studioTool" aria-label={title} title={title} onClick={onClick} aria-pressed={pressed} disabled={disabled}>{children}</SurfaceButton>;
}
export function Pick({ path, children, open = false }: { path: string; children?: ReactNode; open?: boolean }) {
  const { a, select, enter } = useStudio();
  return <SurfaceButton surface="studioPick" title={path} onClick={() => open ? enter(path) : select(path)}>{children ?? describe(a, path)}</SurfaceButton>;
}
export const PALETTE = ["--info-text", "--series-1", "--series-3", "--series-4", "--series-2", "--caution-text", "--positive-text", "--agent-mark"];
export const ink = (i: number) => "var(" + PALETTE[i % PALETTE.length] + ")";
