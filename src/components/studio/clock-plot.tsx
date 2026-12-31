import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { ClockReport } from "@/domain/studio/clock/record";
import { Action } from "@/components/cloud/ui";
import { number, reading } from "./context";
import { Menu } from "./controls";

type Series = NonNullable<ClockReport["series"]>[number];

function Plot({ signal, unit }: { signal: Series; unit: string }) {
  const { points } = signal;
  const last = points.length - 1;
  const [at, set] = useState(last);
  const cursor = points[at];
  const values = points.flatMap(p => [p.separate, p.connected]);
  const top = Math.max(...values), bottom = Math.min(...values);
  const span = points[last].at - points[0].at;
  const x = (i: number) => span > 0 ? 500 * (points[i].at - points[0].at) / span : 500 * i / last;
  const y = (n: number) => top === bottom ? 52 : 99 - (n - bottom) * 94 / (top - bottom);
  const path = (field: "separate" | "connected") =>
    points.map((p, i) => (i ? "L" : "M") + x(i) + " " + y(p[field])).join("");
  const step = reading(cursor.at, unit);
  return <div className="clock-plot">
    <div className="clock-legend"><span>At {step}</span>
      <span>Separate <b>{reading(cursor.separate, signal.unit)}</b></span>
      <span>Connected <b>{reading(cursor.connected, signal.unit)}</b></span>
    </div>
    <div className="clock-lines">
      <div><span>{number(top, true)}</span><span>{number(bottom, true)}</span></div>
      <svg aria-hidden="true" viewBox="0 0 500 105" preserveAspectRatio="none">
        <path d="M0 5 H500 M0 52 H500 M0 99 H500" className="clock-rule"/>
        <path d={path("separate")} className="clock-alone"/>
        <path d={path("connected")} className="clock-both"/>
        <path d={"M" + x(at) + " 0 v105"} className="clock-guide"/>
      </svg>
      <Input type="range" density="compact" aria-label="Inspect aligned sample" aria-valuetext={step + ", separate " +
        reading(cursor.separate, signal.unit) + ", connected " + reading(cursor.connected, signal.unit)}
        min="0" max={last} value={at} onChange={e => set(Number(e.target.value))} />
    </div>
    <div className="clock-axis"><span>{reading(points[0].at, unit)}</span>
      <span>{points.length} plotted samples</span><span>{reading(points[last].at, unit)}</span></div>
  </div>;
}

export function Comparison({ report }: { report: ClockReport }) {
  const { measures = [], series = [], installation } = report;
  const [page, go] = useState(0);
  const [signal, choose] = useState(() => measures.find(m => m.original !== null && m.separate !== m.connected && m.signal !== null)?.path ??
    series.find(s => s.points.some(p => p.separate !== p.connected))?.path ?? series[0]?.path);
  const shown = series.find(s => s.path === signal);
  if (!installation || !measures.length) return null;
  return <section className="st-block st-list">
    <div className="clock-between">
      <h3>Effect of the connections</h3>
      {!!shown && <Menu label="Signal" options={series.map(s => ({ value: s.path, label: s.path }))} value={shown.path} choose={choose}/>}
    </div>
    {shown && <Plot signal={shown} key={shown.path} unit={installation.parent.unit}/>}
    <p>Both runs use the new step. Separate uses the component defaults. Connected uses your selected signals.</p>
    <table className="clock-table" aria-label="Impact of the selected signals">
      <thead><tr><th>Measurement</th><th>Separate</th><th>Connected</th></tr></thead>
      <tbody>{measures.slice(page, page + 8).map((m, i) => <tr key={i}>
        <th scope="row">{m.label}<small>{m.path}{m.unit && " · " + m.unit}</small></th>
        <td>{number(m.separate)}</td><td>{number(m.connected)}</td>
      </tr>)}</tbody>
    </table>
    {measures.length > 8 && <div className="clock-between">
      <Action disabled={!page} onClick={() => go(page - 8)}>Previous</Action>
      <span>{page + 1}–{Math.min(page + 8, measures.length)} of {measures.length}</span>
      <Action disabled={page + 8 >= measures.length} onClick={() => go(page + 8)}>Next</Action>
    </div>}
    {measures.some(m => m.reading === "integral" && m.original == null && report.scale.basis !== "same") &&
      <small>Component integrals use the original time unit here. In the model they use the parent clock.</small>}
  </section>;
}
