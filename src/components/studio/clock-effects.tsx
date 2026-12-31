import { useState } from "react";
import type { ClockReport } from "@/domain/studio/clock/record";
import type { Explanation } from "@/domain/studio/clock/effects";
import { connectionPacket } from "@/domain/studio/clock/tracking";
import { Action } from "@/components/cloud/ui";
import { reading, number, message } from "./context";
import { Menu, saveFile } from "./controls";

type Completed = Extract<Explanation, { ok: true }>;
type View = "Combinations" | "Shares" | "Interactions";

const code = (i: number) => "ABCDEF"[i];

function Combination({ mask, n }: { mask: number; n: number }) {
  return <span className="clock-mask">{Array.from({ length: n }, (_, i) =>
    <span key={i} data-active={!!(mask & (1 << i))}>
      <span aria-hidden="true">{code(i)}</span>
      <span className="sr-only">{code(i)} {mask & (1 << i) ? "on" : "off"} </span>
    </span>)}</span>;
}

function Detail({ e, index, dt, timeUnit }: { e: Completed; index: number; dt: number; timeUnit: string }) {
  const [page, go] = useState(0);
  const [view, choose] = useState<View>("Combinations");
  const { base, half, drift } = e.effects[index];
  const tables: View[] = ["Combinations", "Shares"];
  if (e.signals.length > 1) tables.push("Interactions");
  const sets = [...e.trials].sort((a, b) => a.mask - b.mask);
  const trial = view === "Combinations";
  const shares = view === "Shares";
  const items = trial ? sets.length : shares ? e.signals.length : base.pairs.length;
  const diff = (v: number, start: number) => {
    const d = v - start;
    return <>{number(v)}{d !== 0 && <small>{d > 0 && "+"}{number(d)}</small>}</>;
  };
  const suffix = (i: number) => shares ? code(i) : code(base.pairs[i].left) + " × " + code(base.pairs[i].right);
  return <>
    <div className="st-actions">
      {tables.map(t => <Action key={t} aria-pressed={view === t} onClick={() => { go(0); choose(t); }}>{t}</Action>)}
    </div>
    <small>{trial ? "Active letters mark connections. Small numbers show change from the first row, which uses default inputs." :
      shares ? "Alone changes one connection. Share averages its effect across every order of connection. Shares sum to the total change." :
      "Each pair measures what changes when the two signals act together, beyond their separate effects. Pair terms and single effects explain the same total as shares."}</small>
    <table className="clock-table clock-subsets" aria-label={"Connection " + view.toLowerCase()}>
      <thead><tr><th>{trial ? "Connected" : shares ? "Signal" : "Pair"}</th>
        <th>{shares ? "Alone" : reading(dt, timeUnit)}</th>
        {(shares || half || trial) && <th>{shares ? "Share" : half ? reading(dt / 2, timeUnit) : "Change"}</th>}</tr></thead>
      <tbody>
        {Array.from({ length: Math.min(8, items - page) }, (_, j) => {
          const i = j + page;
          const row = sets[i];
          return trial ? <tr key={row.mask}>
            <th scope="row"><Combination mask={row.mask} n={e.signals.length} />
              {(row.base.held || row.half?.held) && <small>Check failed</small>}</th>
            <td>{diff(row.base.values[index], base.baseline)}</td>
            <td>{row.half && half ? diff(row.half.values[index], half.baseline) : number(row.base.values[index] - base.baseline)}</td>
          </tr> : <tr key={i}>
            <th scope="row">{suffix(i)}</th>
            <td>{number(shares ? base.shares[i].alone : base.pairs[i].value)}</td>
            {(shares || half) && <td>{number(shares ? base.shares[i].share : half?.pairs[i].value)}</td>}
          </tr>;
        })}
      </tbody>
    </table>
    {items > 8 && <div className="clock-between">
      <Action disabled={!page} onClick={() => go(page - 8)}>Previous</Action>
      <span>{page + 1}–{Math.min(page + 8, items)} of {items}</span>
      <Action disabled={page + 8 >= items} onClick={() => go(page + 8)}>Next</Action>
    </div>}
    {drift === undefined ? <small>Half-step check exceeds the simulation budget.</small> :
      <small>Largest half-step difference across results, shares and pair effects was {number(drift)}.
        This checks sensitivity to the step size. It does not bound the true error.</small>}
  </>;
}

export function Breakdown({ report }: { report: ClockReport }) {
  const { measures = [], explanation: e, installation } = report;
  const [index, set] = useState(() => Math.max(0, measures.slice(0, 64).findIndex(m => m.original !== null && m.separate !== m.connected)));
  const [error, warn] = useState("");
  if (!e || !installation) return null;
  if (!e.ok) return <section className="st-block st-list"><h3>Connection effects</h3><p>{e.reason}</p></section>;
  const { base } = e.effects[index];
  const m = measures[index];
  return <section className="st-block st-list clock-effects">
    <div className="clock-between">
      <h3>Connection effects</h3>
      <Menu label="Measurement" value={String(index)} choose={v => { warn(""); set(Number(v)); }}
        options={e.effects.map(({ index: i }) => ({ label: measures.filter(m => m.label === measures[i].label).length > 1 ? measures[i].label + " · " + measures[i].path : measures[i].label, value: String(i) }))}/>
    </div>
    <div className="clock-counts">
      <span>Change<b>{reading(base.delta, m.unit)}</b></span>
      <span>Combinations<b>{number(e.sets)}</b></span>
      <span>Orders<b>{number(e.orders)}</b></span>
      <span>Runs<b>{number(e.tested)}</b></span>
    </div>
    <div className="clock-key">{e.signals.map((s, i) =>
      <span key={i}><b>{code(i)}</b> {s.from} → {s.to}</span>)}</div>
    {!!e.held && <p role="status">{e.held} combinations failed at least one check. Kept for comparison.
      {e.changedVerdicts > 0 && " The finer step changed " + e.changedVerdicts + " outcomes."}</p>}
    <Detail key={index} e={e} index={index} dt={installation.grid.dt} timeUnit={installation.parent.unit} />
    <div className="st-actions">
      <Action onClick={() => {
        try {
          const packet = connectionPacket(e, index);
          saveFile("connection-metrics.json", JSON.stringify(packet, null, 2));
          warn("");
        } catch (err) { warn(message(err)); }
      }}>MLflow metrics</Action>
      <small>Results and check counts for this measurement only. Excludes labels, IDs and equations.</small>
    </div>
    {error && <p role="alert">{error}</p>}
    <small>Baseline only. This measures the connections inside this model.{measures.length > 64 && " Showing the first 64 measurements."}</small>
  </section>;
}
