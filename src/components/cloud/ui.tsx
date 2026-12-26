"use client";

import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useId, type ComponentProps, type ReactNode } from "react";
import { ArrowCounterclockwise, Dismiss, Search } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { CloudLink } from "./data";
export { CloudLink };

export const percent = (n: number) => (n * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";
export const cost = (n?: number | null) => n == null ? "Unavailable" : (n / 1e6).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n && n < 1000 ? 6 : 4 });
export const duration = (ms?: number) => ms == null ? "Unknown" : ms < 1000 ? Math.round(ms) + " ms" : ms < 60_000 ? +(ms / 1000).toFixed(1) + " s"
  : ms < 3600_000 ? +(ms / 60_000).toFixed(1) + " min" : +(ms / 3600_000).toFixed(1) + " h";
export const time = (ts: number | string) => new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const short = (id: string) => id.replace(/^[a-z]+_/, "").slice(0, 8);
export const canEdit = (role: string) => ["Editor", "Admin", "Owner"].includes(role);

export function CloudTitle({ title, subline, children }: { title: ReactNode; subline?: ReactNode; children?: ReactNode }) {
  return <header className="cloud-head">
    <div className="min-w-0 flex-1"><h1>{title}</h1>{subline && <div className="cloud-sub">{subline}</div>}</div>
    {children && <div className="cloud-actions">{children}</div>}
  </header>;
}

export function Action({ primary, danger, className, ...props }: ComponentProps<"button"> & { primary?: boolean; danger?: boolean }) {
  return <SurfaceButton type="button" surface={primary ? "primary" : danger ? "danger" : "secondary"} className={className} {...props} />;
}

export function Jump({ primary, className, ...props }: ComponentProps<typeof CloudLink> & { primary?: boolean }) {
  return <CloudLink className={cn("cloud-action", primary && "primary", className)} {...props} />;
}

export function State({ value, label }: { value: string; label?: string }) {
  return <span className="cloud-state" data-state={value}><i aria-hidden />{label ?? value.replaceAll("_", " ")}</span>;
}

export function Notice({ children, role = "alert" }: { children: ReactNode; role?: "alert" | "status" }) {
  return !children ? null : <p className="cloud-note" role={role}>{children}</p>;
}

export function Loading({ error, retry }: { error?: Error; retry?: () => void }) {
  return <div className="px-5 py-8 t-body text-muted-foreground">
    {error ? <><Notice>{error.message}</Notice>{retry && <Action onClick={retry}>Try again</Action>}</> : <span role="status">Loading workspace…</span>}
  </div>;
}

export function Section({ title, children, actions }: { title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  const id = useId();
  return <section className="cloud-section" aria-labelledby={id}>
    <div className="cloud-section-bar"><h2 id={id}>{title}</h2>{actions && <div className="cloud-actions">{actions}</div>}</div>
    {children}
  </section>;
}

export function Facts({ values }: { values: [string, ReactNode][] }) {
  return <dl className="cloud-facts">{values.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
}

export function Measures({ values }: { values: [string, ReactNode, string?][] }) {
  return <dl className="cloud-measures">{values.map(([key, value, detail]) => (
    <div key={key}><dt>{key}</dt><dd>{value}</dd>{detail && <small>{detail}</small>}</div>
  ))}</dl>;
}

export function Filter({ label, value, change }: { label: string; value: string; change: (s: string) => void }) {
  return <div className="cloud-search"><Search aria-hidden /><Input density="compact" type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => change(e.target.value)} />
    {value && <SurfaceButton type="button" onClick={() => change("")} aria-label="Clear filter"><Dismiss /></SurfaceButton>}
  </div>;
}

export function Refresh({ run }: { run: () => void }) {
  return <Action title="Refresh" aria-label="Refresh" onClick={run}><ArrowCounterclockwise /></Action>;
}

export function Modes<T extends string>({ label, choices, value, onSelect }: {
  label: string; choices: readonly (readonly [T, string])[]; value: T; onSelect: (choice: T) => void;
}) {
  return <div className="cloud-modes" role="group" aria-label={label}>
    {choices.map(([choice, text]) => <SurfaceButton key={choice} type="button" aria-pressed={value === choice} onClick={() => onSelect(choice)}>{text}</SurfaceButton>)}
  </div>;
}

export function InputGroup({ label, children, description }: { label: string; children: ReactNode; description?: string }) {
  return <label className="cloud-field"><span>{label}</span>{children}{description && <small>{description}</small>}</label>;
}

export function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  return <span className="cloud-progress">
    <progress aria-label={label} value={value} max={total || 1} />{value}/{total}
  </span>;
}

export function Quiet({ children }: { children: ReactNode }) {
  return <div className="cloud-quiet">{children}</div>;
}
