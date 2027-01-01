"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Assessment, PlacementResult } from "@/domain/studio/placement/search";
import { label, site } from "./placement-setup";
import { number, reading, useStudio } from "./context";

export const ranks = (n: number, total: number) => n + " / " + total;

export function Matrix({ data, plan }: { data: PlacementResult; plan: Assessment }) {
  const { system: s, graph, spec } = data;
  const { select } = useStudio();
  const [edge, choose] = useState(s.arcs.find(([a,b]) => a !== b) ?? s.arcs[0]);
  const [from,to] = edge ?? [0,0];
  const n = s.states.length;
  const uncertain = new Set(s.uncertain.map(([j,i]) => i*n+j));
  const set = new Set(s.arcs.map(([j,i]) => i*n+j));
  const point = (i: number) => <small data-site={plan.selected.includes(i)}>{label(i)}</small>;
  const clicked = (i: number, j: number) => s.states[j].path + " to " + s.states[i].path;
  return <section className="st-block st-list">
    <div className="st-strip"><h3>Local state matrix</h3>
      <small>Scaled rates per {s.unit} · Selected {plan.selected.map(label).join(", ") || "None"}</small></div>
    <div className="pc-matrix-wrap" tabIndex={0} aria-label="State couplings">
      <table className="pc-matrix">
        <thead><tr><th>Rate ↓</th>{s.states.map((_,j) => <th key={j}>{point(j)}</th>)}</tr></thead>
        <tbody>{s.states.map((_,i) => <tr key={i}><th>{point(i)}</th>
          {s.states.map((v,j) => <td key={j}>
            {set.has(i*n+j) ? <SurfaceButton title={clicked(i,j)} aria-label={clicked(i,j)} aria-pressed={i===to && j===from}
              data-sign={Math.sign(s.fine[i][j])} data-warn={uncertain.has(i*n+j)}
              onClick={() => choose([j,i])}>{number(s.fine[i][j], true)}{uncertain.has(i*n+j) && " *"}</SurfaceButton> : "·"}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>
    {edge ? <>
      <div className="st-strip"><strong>{label(from)} → {label(to)}</strong>
        <small>Fine {number(s.fine[to][from])} · Coarse {number(s.coarse[to][from])}</small></div>
      <p>{s.states[from].path} affects the rate of {s.states[to].path}. {uncertain.has(to*n+from) && "The sampled slopes disagree. Inspect operating limits."}</p>
    </> : <p>No state-dependent rate terms.</p>}
    <p>A dot means the equation has no such dependency. Zero means the dependency exists but has no resolved local effect. The graph treats nonzero parameters as independent.</p>
    <div className="st-strip"><h3>Required groups</h3><small>{spec.kind === "sensor" ? "Terminal components" : "Source components"}</small></div>
    {graph.roots.map((group,i) => {
      const covered = group.some((j) => plan.selected.includes(j));
      return <div key={i} className="pc-reading"><span>{group.map(label).join(", ")}</span><strong data-warn={!covered}>{covered ? "Covered" : "Missing"}</strong></div>;
    })}
    <p>Each group needs a dedicated channel. Other states also need distinct connections in the {spec.kind === "sensor" ? "reversed" : "forward"} network.</p>
    <div className="st-strip"><h3>State index</h3><small>At {reading(s.time,s.unit)}</small></div>
    {s.states.map((state,i) => <div className="pc-reading" key={state.path}>
      <div><strong data-site={plan.selected.includes(i)}>{label(i)} · {site(data,i)}</strong><small>{state.path} · Scale {reading(state.scale,state.unit)}</small></div>
      {!state.hidden && <Action onClick={() => select(state.path)}>Inspect</Action>}
    </div>)}
  </section>;
}

export function Failures({ data, plan, drop, lost }: {
  data: PlacementResult; plan: Assessment; drop: (v?: string) => void; lost?: string;
}) {
  const { system:s } = data;
  const active = plan.losses.find((l) => s.states[l.lost].path === lost);
  return <section className="st-block st-list">
    <div className="st-strip"><h3>Lose one channel</h3><small>Independent outages</small></div>
    <p>Each row removes one {data.spec.kind} and keeps the state itself. Select a row to inspect the remaining layout.</p>
    {!plan.losses.length ? <small>No channel to remove.</small> :
      <div className="pc-response" role="group" aria-label="Outage cases">
        <div><small>Unavailable</small><small>Match</small><small>Rank</small><small>Test</small></div>
        {plan.losses.map((r) => <SurfaceButton key={r.lost} aria-pressed={r === active} aria-label={"Lose "+label(r.lost)}
          onClick={() => drop(r === active ? undefined : s.states[r.lost].path)}>
          <span>{label(r.lost)} · {site(data,r.lost)}</span><span>{r.matched}</span><span>{r.rank}</span>
          <span data-warn={!r.eligible}>{r.eligible ? "Pass" : "Fail"}</span>
        </SurfaceButton>)}
      </div>}
    {active && <>
      <div className="st-strip"><h3>{label(active.lost)} unavailable</h3><Action onClick={() => drop()}>Restore</Action></div>
      <p>{active.unseen.length ? "No path for " + active.unseen.map(label).join(", ") : "Every state still has a path."}</p>
      {active.shortage && <p data-warn>{active.shortage.targets.map(label).join(", ")} require distinct links. Available endpoints {active.shortage.choices.map(label).join(", ") || "none"}.</p>}
      {active.rank < s.states.length && <p data-warn>Only {active.rank} of {s.states.length} directions remain resolved in the local calculation.</p>}
    </>}
    <p>These tests cover one lost channel. Common power, communication and physical failures need separate assessment in Reliability.</p>
  </section>;
}
