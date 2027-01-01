"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import type { PlacementResult } from "@/domain/studio/placement/search";
import type { Placement } from "@/domain/studio/placement/spec";
import { parentOf } from "@/domain/studio/format";
import { Field, Menu } from "./controls";
import { number, useStudio } from "./context";

export function site(d: PlacementResult, i: number) {
  const { path, hidden, label } = d.system.states[i];
  if (hidden) return "Lag " + path.split("/").at(-1);
  const key = parentOf(path);
  return key ? key.split(".").at(-1)! + " / " + label : label;
}
export const label = (i: number) => "S" + (i + 1);
export const price = (n: number) => number(n) + (n === 1 ? " unit" : " units");

export function Setup({ data, apply, close }: { data: PlacementResult; apply: (s: Placement) => void; close: () => void }) {
  const { a } = useStudio();
  const { system: model, spec } = data;
  const [statuses, select] = useState<string[]>(data.offers.map((o) => o.status));
  const controls = [...a.controls].filter(([path]) => path in spec.settings);
  const [value, set] = useState(controls.map(([k]) => k));
  const [which, pick] = useState("");
  const { start, stop, unit, dt } = a.book.time;
  const available = [...a.controls].filter(([key]) => !value.includes(key));
  return <form className="pc-setup" onSubmit={(e) => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const v = (key: string) => Number(fields.get(key));
    const prices: Record<string, number> = {}, scales: Record<string, number> = {};
    const installed: string[] = [], blocked: string[] = [];
    model.states.forEach((s, i) => {
      if (s.hidden) return;
      if (statuses[i] === "installed") installed.push(s.path);
      if (statuses[i] === "blocked") blocked.push(s.path);
      prices[s.path] = v("price" + i);
      if (fields.get("scale" + i)) scales[s.path] = v("scale" + i);
    });
    const settings = Object.fromEntries(value.map((k, i) => [k, v("control" + i)]));
    apply({ ...spec, installed, blocked, settings, prices, scales, tick: v("tick"),
      budget: fields.get("budget") ? v("budget") : undefined, tolerance: v("tolerance") });
  }}>
    <div className="st-block st-list">
      <div className="st-strip"><h3>{spec.kind === "sensor" ? "Sensor" : "Actuator"} access</h3><small>One dedicated channel per stock</small></div>
      <p>Keep existing channels at no extra cost. Block inaccessible sites. Enter integer installation costs in one common unit. Sensors and actuators have separate access and price lists.</p>
      <div className="pc-channel-head"><small>State</small><small>Availability</small><small>Unit cost</small><small>Scale</small></div>
      {model.states.map((s, i) => <div key={i} className="pc-channel">
        <div className="pc-field"><strong>{label(i)} · {s.label}</strong><small>{s.hidden ? "Delay memory" : s.path}</small></div>
        {s.hidden ? <small>Unavailable</small> : <>
          <Menu label={"Access " + label(i)} value={statuses[i]} choose={(str) => select(statuses.map((prev,j) => i === j ? str : prev))}
            options={[{ value:"available", label:"Available" }, { value:"installed", label:"Installed" }, { value:"blocked", label:"Blocked" }]} />
          <Field label={"Cost " + label(i)} type="number" name={"price" + i} min={0} max={100000000} step={1} required defaultValue={data.offers[i].price} />
          <Field label={"Scale " + label(i)} type="number" name={"scale" + i} min={1e-12} max={1e15} placeholder={number(s.scale)} defaultValue={spec.scales[s.path]} />
        </>}
      </div>)}
      <small>Blank scales use the operating magnitude or 1, whichever is larger. Scaling affects the numerical test.</small>
    </div>
    <div className="st-block st-list">
      <h3>Operating point</h3>
      <Field label="Sample index" type="number" name="tick" step={1} min={0} max={Math.round((stop - start) / dt)} required defaultValue={spec.tick}
        help={"Start at " + number(start) + " " + unit + ". Each sample advances " + number(dt) + " " + unit + "."} />
      <Field label="Added budget" type="number" name="budget" step={1} min={0} max={100000000} placeholder="No cap" defaultValue={spec.budget} />
      <Field label="Rank tolerance" type="number" name="tolerance" min={1e-10} max={1e-3} required defaultValue={spec.tolerance} help="Retest at 10 times this threshold on a coarser difference." />
      <h3>Model settings</h3>
      {value.map((key,i) => <div className="pc-pair" key={key}>
        <Field label={key} type="number" name={"control"+i} required defaultValue={spec.settings[key] ?? a.controls.get(key)} />
        <Action aria-label={"Remove "+key} onClick={() => set(value.filter((k) => key !== k))}>Remove</Action>
      </div>)}
      {available.length > 0 && value.length < 48 && <div className="pc-pair">
        <Menu label="Parameter" value={which} options={available.map(([k]) => k)} choose={pick} placeholder="Select a constant" />
        <Action disabled={!which} onClick={() => { set([...value,which]); pick(""); }}>Add</Action>
      </div>}
      <small>These settings apply to the test only. Discrete controller commands are excluded.</small>
      <div className="st-actions"><Action type="submit" primary>Calculate placement</Action><Action onClick={close}>Cancel</Action></div>
    </div>
  </form>;
}
