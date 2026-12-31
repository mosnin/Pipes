"use client";

import { useEffect, useLayoutEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Action, InputGroup } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Add, ChevronRight } from "@/components/ui/icon";
import type { Scope } from "@/domain/studio/assemble";
import { describe } from "@/domain/studio/projection";
import { type Mode, useStudio } from "./context";

export function Field({ label, help, ...input }: ComponentProps<typeof Input> & { label: string; help?: string }) {
  return <InputGroup label={label} description={help}><Input density="compact" aria-label={label}
    step={input.type === "number" ? "any" : undefined} {...input} /></InputGroup>;
}
type Option = { value: string; label: string; disabled?: boolean };
export function Menu({ label, options, value, choose, placeholder, disabled, help }: {
  label: string; options: (string | Option)[]; value: string; choose: (v: string) => void;
  placeholder?: string; disabled?: boolean; help?: string;
}) {
  const [filter, query] = useState("");
  const many = options.length > 44;
  const normalized = options.map((o) => typeof o === "string" ? { label: o, value: o } : o);
  const list = !many || !filter ? normalized : normalized.filter((o) =>
    o.value === value || (o.value + " " + o.label).toLowerCase().includes(filter.toLowerCase()));
  return <div className="st-menu">
    <div className="cloud-field">
      <span>{label}</span>
      {many && <Input density="compact" placeholder="Filter choices" aria-label={"Filter " + label}
        value={filter} onChange={(e) => query(e.target.value)} />}
      <Select size="sm" aria-label={label} value={value} options={list} disabled={!list.length || disabled}
        onValueChange={(next) => { choose(next); query(""); }} placeholder={placeholder ?? "Choose"} />
      {help && <small>{help}</small>}
    </div>
  </div>;
}
function revealActive(node:HTMLElement|null) {
  if(!node || node.scrollWidth<=node.clientWidth) return;
  const active=node.querySelector<HTMLElement>('[aria-pressed="true"]');
  if(!active) return;
  const range=node.getBoundingClientRect(), selected=active.getBoundingClientRect();
  if(selected.right>range.right) node.scrollLeft+=selected.right-range.right+8;
  if(selected.left<range.left) node.scrollLeft-=range.left-selected.left+8;
}
export function toggleList<T extends string>(values: readonly T[], value: T, choose: (t: T) => void, label: string) {
  return <nav className="st-segments" aria-label={label} ref={revealActive}>{values.map((text) =>
    <SurfaceButton key={text} aria-pressed={value === text} type="button" onClick={() => choose(text)}>{text}</SurfaceButton>
  )}</nav>;
}
export function Segments<T extends string>({values,value,onChange,label}:{
  values:readonly T[];value:T;onChange:(v:T)=>void;label:string;
}){
  return toggleList(values,value,onChange,label);
}
export function Head({ title, detail, children }: { title: string; detail?: ReactNode; children?: ReactNode }) {
  return <div className="st-header">
    <div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>
    {children && <div className="st-actions">{children}</div>}
  </div>;
}
export function Aside({ title, children }: { title: string; children: ReactNode }) {
  return <aside className="st-block st-list"><h3>{title}</h3>{children}</aside>;
}
export function Empty({ label, add = true }: { label: string; add?: boolean }) {
  const { change } = useStudio();
  return <div className="st-block st-list"><p>{label}</p>{add && <Action onClick={() => change("Build")}><Add />Add part</Action>}</div>;
}
export function LinkTo({ view, children }: { view: Mode; children?: ReactNode }) {
  const { change } = useStudio();
  return <SurfaceButton onClick={() => change(view)}>{children ?? view}<ChevronRight /></SurfaceButton>;
}
export function usePanelFocus<T>() {
  const [current, set] = useState<T>();
  // Move focus during the commit. A deferred frame can take the next Enter
  // away from a menu trigger and implicitly submit the form instead.
  useLayoutEffect(() => {
    if (current === undefined) return;
    const block = document.querySelector<HTMLElement>(".st-scroll [data-edit-focus]");
    if (!block || block.contains(document.activeElement)) return;
    if (block.getBoundingClientRect().top > window.innerHeight * .58) block.scrollIntoView({ block: "start" });
    block.querySelector<HTMLElement>(
      'input:not([type="hidden"]):enabled, textarea:enabled, button[aria-haspopup="menu"]:enabled'
    )?.focus({ preventScroll: true });
  }, [current]);
  const choose = (choice?: T) => set(choice);
  return { value: current, choose };
}
export function instanceLabel(scope: Scope) { return scope.name + (scope.path ? " · " + scope.path : " · root"); }
export function useChoices() {
  const { a } = useStudio();
  const option = (value: string) => ({ value, label: describe(a, value) + " · " + (value || "root") });
  return {
    vars: [...a.variables.values()].filter((v) => v.part.kind !== "cloud").map((v) => option(v.path)),
    scopes: [...a.scopes.keys()].map(option),
    controls: [...a.controls.keys()].map(option), option
  };
}

export function saveFile(filename: string, contents: string, type = "application/json") {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function useEscape(cancel: () => void) {
  useEffect(() => {
    const exit = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) cancel(); };
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, [cancel]);
}
