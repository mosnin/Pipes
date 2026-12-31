"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { type Assembly } from "@/domain/studio/assemble";
import { occurrences } from "@/domain/studio/composition";
import { matches } from "@/domain/studio/clock/exchange";
import { commonGrid } from "@/domain/studio/clock/grid";
import { duration, equalityText, fixedScale, timeScale, type Scale, type ScaleInput } from "@/domain/studio/clock/scale";
import type { ClockResult } from "@/domain/studio/clock/record";
import type { Answer, Request } from "./clock-worker";
import { calculation, type Computation } from "./calculation";
import { message, number, reading, useStudio } from "./context";
import { Field, Menu, saveFile } from "./controls";
import { Breakdown } from "./clock-effects";
import { Comparison } from "./clock-plot";
import "./clock-review.css";

function estimate(a: Assembly, source: Assembly, terms: ScaleInput) {
  try {
    const scale = timeScale(source.book.time.unit, terms);
    const time = source.book.time;
    const grid = commonGrid(a.book.time, {
      start: duration(scale, time.start), stop: duration(scale, time.stop),
      dt: duration(scale, time.dt), unit: terms.target
    });
    return { grid, scale };
  } catch (error) { return { error: message(error) }; }
}

function Ticks({ parent, child, scale, step }: { parent: number; child: number; scale: Scale; step: number }) {
  const n = Math.min(18, Math.max(6, Math.max(parent, child) * 2));
  return <div className="clock-grid" aria-label="First aligned intervals">
    {([["Parent", parent], ["Component", child], ["Combined", 1]] as const).map(([label, every]) =>
      <div key={label}>
        <span>{label}</span>
        <svg viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">
          <path className="clock-rule" d="M1 12H299"/>
          <path className="clock-ticks" d={Array.from({ length: Math.floor(n / every) + 1 }, (_, i) =>
            "M" + (1 + i * every * 298 / n) + " 6v12").join("")}/>
        </svg>
        <b>{reading(every * step, scale.to)}</b>
      </div>)}
  </div>;
}

function Summary({ data }: { data: ClockResult }) {
  const { report } = data;
  const { summary: s, installation: active, comparisons, blocked } = report;
  return <>
    <section className="st-block st-list">
      <h3>{blocked ? "Converted separately" : "Installation replay"}</h3>
      {blocked && <p role="alert">{blocked}</p>}
      {active && <>
        <div className="clock-counts">
          <span>Systems<b>{number(active.systems)}</b></span>
          <span>Copies added<b>{active.copies}</b></span>
          <span>Cases<b>{active.parentCases}</b></span>
          <span>Checks passed<b>{active.passing} / {active.checked}</b></span>
        </div>
        <small>{active.path} · {active.method.toUpperCase()} · {number(active.grid.steps)} steps
          {active.grid.window !== "same" && " · The parent runs for a " + active.grid.window + " interval."}</small>
        {(active.method !== active.sourceMethod || active.forcing !== active.sourceForcing) &&
          <p>The parent controls integration and input sampling. These settings differ from the component.</p>}
      </>}
      {report.retainedInSource.length > 0 && <small>The component keeps its own {report.retainedInSource.join(", ")}.
        The joined model uses the parent’s settings and scenarios.</small>}
    </section>
    <Comparison report={report} />
    <Breakdown report={report} />
    <section className="st-block st-list">
      <h3>{s.scale.basis === "same" ? "Component replay" : "Standalone replay"}</h3>
      <p>{number(s.values)} values matched across {s.cases} {s.cases === 1 ? "case" : "cases"}.
        Largest normalized difference {s.highest.toExponential(2)}. Tolerance {s.tolerance.toExponential()}.</p>
      <small>{s.rates} material rates · {s.delays} delays · {s.gates} time gates · {s.integrals} integrals · {s.contracts} timing contracts</small>
      {!!s.initial && <small>Keep the {s.initial} conversion constants used by initial conditions fixed.</small>}
      <details><summary>Case results</summary>
        <table className="clock-table"><thead><tr><th>Case</th><th>Values</th><th>Checks passed</th></tr></thead>
          <tbody>{comparisons.map(c => <tr key={c.caseId}><th scope="row">{c.caseId}</th><td>{number(c.values)}</td>
            <td>{c.checks ? c.passed + " / " + c.checks : "None"}</td></tr>)}</tbody>
        </table>
      </details>
      <div className="st-actions">
        <Action onClick={() => saveFile("converted-system.json", JSON.stringify(data.converted, null, 2))}>{s.scale.basis === "same" ? "Component JSON" : "Converted JSON"}</Action>
        <Action onClick={() => saveFile("clock-review.json", JSON.stringify(report, null, 2))}>Review JSON</Action>
      </div>
    </section>
  </>;
}

const integer = (text: string) => /^[1-9][0-9]{0,9}$/.test(text) ? Number(text) : 0;

export function ClockReview({ source, back }: { source: Assembly; back: () => void }) {
  const { a, scope, update } = useStudio();
  const target = a.book.time.unit, from = source.book.time.unit;
  const same = from === target;
  const fixed = fixedScale(from, target);
  const [left, setLeft] = useState("1"), [right, setRight] = useState("");
  const [all, setAll] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [data, show] = useState<ClockResult>();
  const current = useRef<Computation<Answer> | null>(null);
  const options = useMemo(() => matches(a, scope.path, source), [a, scope.path, source]);
  const copies = occurrences(a, scope.definition.id).length;
  const terms = { target, equality: fixed ?? { source: integer(left), target: integer(right) } };
  const valid = terms.equality.source > 0 && terms.equality.target > 0 &&
    terms.equality.source <= 1e9 && terms.equality.target <= 1e9;
  const plan = valid ? estimate(a, source, terms) : undefined;
  const [page, go] = useState(0);
  useEffect(() => () => { current.current?.terminate(); current.current = null; }, []);
  function reset() {
    current.current?.terminate();
    current.current = null;
    wait(false); show(undefined); warn("");
  }
  function run() {
    reset();
    const work = calculation<Answer>(() => new Worker(new URL("./clock-worker.ts", import.meta.url), { type: "module" }));
    current.current = work;
    wait(true);
    function complete(answer: Answer) {
      if (current.current !== work) return;
      current.current = null;
      work.terminate();
      wait(false);
      if ("result" in answer) show(answer.result);
      else warn(answer.error);
    }
    work.onmessage = ({ data }) => complete(data);
    work.onerror = error => complete({ error });
    const signals = options.pairs.filter(p => selected.includes(p.from + "/" + p.to)).map(({ from, to }) => ({ from, to }));
    const request: Request = {
      parent: a.book, source: source.book, terms,
      where: { path: scope.path, all, ...(signals.length ? { signals } : {}) }
    };
    try { work.start(request); }
    catch { complete({ error: "Could not start a clock review." }); }
  }
  const installed = data?.installed;
  return <div className="st-scroll clock-review">
    <header className="st-header">
      <div><h2>Clock review</h2><p>{source.root.name} into {scope.name}</p></div>
      <div className="st-actions">
        <Action onClick={back}>Back to library</Action>
      </div>
    </header>
    <div className="clock-layout">
      <aside className="st-block st-list">
        <h3>Time units</h3>
        {same ? <p>Both use {target}. No rate conversion needed.</p> : fixed ? <p>{equalityText(timeScale(from, terms))}</p> : <>
          <small>Declare two equal durations. Use fixed periods only. Months and custom units have no automatic conversion.</small>
          <Field label={"Source units (" + from + ")"} inputMode="numeric" value={left}
            onChange={e => { reset(); setLeft(e.target.value); }} />
          <Field label={"Parent units (" + target + ")"} inputMode="numeric" value={right}
            onChange={e => { reset(); setRight(e.target.value); }} />
        </>}
        {copies > 1 && <Menu label="Where to insert" value={all ? "all" : "one"} choose={v => { reset(); setAll(v === "all"); }}
          options={[{ value: "one", label: "Only " + scope.path }, { value: "all", label: "All " + copies + " copies" }]} />}
        <h3>Signals</h3>
        {options.count ? <>
          <small>Select up to 16 signals. Each input takes one source. Unconnected inputs keep their default values.</small>
          {options.pairs.slice(page, page + 6).map(p => {
            const key = p.from + "/" + p.to;
            const active = selected.includes(key);
            return <Action className="clock-pair" key={key} aria-label={p.from + " to " + p.to} aria-pressed={active}
              disabled={!active && selected.length >= 16}
              onClick={() => { reset(); setSelected(active ? selected.filter(k => k !== key)
                : [...selected.filter(k => !k.endsWith("/" + p.to)), key]); }}>
              <span><small>{p.fromName} → {p.toName}</small><b>{p.from}</b> → <b>{p.to}</b><small>{p.input ? "Into component" : "Into parent"} · {p.unit}</small></span>
              <span>{active ? "On" : "Off"}</span>
            </Action>;
          })}
          {options.pairs.length > 6 && <div className="clock-between">
            <Action disabled={!page} onClick={() => go(page - 6)}>Previous</Action>
            <span>{selected.length} selected</span>
            <Action disabled={page + 6 >= options.pairs.length} onClick={() => go(page + 6)}>Next</Action>
          </div>}
          {options.count > options.pairs.length && <small>First 256 of {options.count} matches. Choose a narrower parent for more.</small>}
        </> : <small>No compatible public signals at this level. You can insert the component with its default inputs.</small>}
        {busy ? <Action onClick={reset}>Cancel review</Action> : <Action primary={!installed} disabled={!valid} onClick={run}>
          {data ? "Check again" : same ? "Check installation" : "Check conversion"}</Action>}
        {busy && <p role="status">Replaying both clocks…</p>}
        {error && <p role="alert">{error}</p>}
        {installed && <Action primary onClick={() => update(() => installed, "Inserted " + data.report.installation!.path, "Map", scope.path)}>Insert checked system</Action>}
        {data && <p role="status">{data.report.blocked ? "Review the installation limit below." : "Replay complete. Review the combined results."}</p>}
      </aside>
      <div className="clock-study">
        <section className="st-block st-list">
          <h3>Shared step</h3>
          <p>Parent every {reading(a.book.time.dt, target)} · Component every {reading(source.book.time.dt, from)}</p>
          {plan?.grid && <>
            <Ticks parent={plan.grid.host} child={plan.grid.component} step={plan.grid.dt} scale={plan.scale}/>
            <p>{number(plan.grid.steps)} combined steps over {reading(a.book.time.stop - a.book.time.start, target)}.
              {plan.grid.host > 1 ? " The parent step will be divided by " + number(plan.grid.host) + "." : " The parent step stays the same."}</p>
          </>}
          {plan?.error && <p>{plan.error} You can still check the converted component on its own.</p>}
          {!plan && <p>Enter positive whole counts up to one billion to align the two clocks.</p>}
        </section>
        {data ? <Summary data={data}/> : <section className="st-block st-list">
          <h3>What the review checks</h3>
          <p>Replay {source.root.name} in {target} and compare its signals, events, delays and measurements with the original.</p>
          <p>Test the parent on the shared step, then measure the effect of your connections. Insertion creates an editable draft.</p>
        </section>}
      </div>
    </div>
  </div>;
}
