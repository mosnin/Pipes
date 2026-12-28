"use client";

import { useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { classifyBehaviour, MODE_LABEL } from "@/domain/dynamics/modes";
import { METHODS } from "@/domain/dynamics/types";
import { balance, csv, extremes } from "@/domain/studio/analysis";
import { unitOf } from "@/domain/studio/evaluate";
import { describe } from "@/domain/studio/projection";
import { number, reading, Pick, useStudio, useSize, ink } from "./context";
import { Field, Head, Menu, saveFile, toggleList, useChoices } from "./controls";
import { Timeline, domain } from "./plot";

function Phase({ other }: { other: string }) {
  const { a, report, time, active, step, seek } = useStudio();
  const chart = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(chart, 352);
  const x = report?.run.series[active], y = report?.run.series[other];
  if (!x || !y) return <div className="st-block">Choose two variables to draw a phase portrait.</div>;
  const dx = domain(x), dy = domain(y);
  const width = Math.max(240, w), height = Math.max(180, h - 36);
  const left = 68, right = width - 40, top = 18, bottom = height - 45;
  const px = (i: number) => left + (x[i] - dx.lo) / (dx.hi - dx.lo) * (right - left);
  const py = (i: number) => top + (dy.hi - y[i]) / (dy.hi - dy.lo) * (bottom - top);
  const ticks = [0, .25, .5, .75, 1];
  const point = (i: number) => px(i).toFixed(2) + "," + py(i).toFixed(2);
  const stride = Math.max(1, Math.floor(x.length / 8000));
  const pts: string[] = [];
  for (let i = 0; i < x.length; i += stride) pts.push(point(i));
  const label = (key: string, value: number) => describe(a, key) + " " + reading(value, unitOf(a, key), true);
  return <div className="st-phase" ref={chart}>
    <div className="st-strip"><span>Y · {label(other, y[step])}</span><span>{reading(time, a.book.time.unit)}</span></div>
    <svg role="img" aria-label={"Phase portrait of " + active + " and " + other} width={width} height={height} onPointerDown={(e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      let best = Infinity, target = 0;
      for (let i = 0; i < x.length; i++) {
        const d = Math.hypot(e.clientX - rect.left - px(i), e.clientY - rect.top - py(i));
        if (d < best) { best = d; target = i; }
      }
      seek(target);
    }}>
      {ticks.map((t) => {
        const tx = left + t * (right - left), ty = bottom - t * (bottom - top);
        return <g key={t}>
          <path d={"M" + left + " " + ty + "H" + right + " M" + tx + " " + bottom + "V" + top}
            stroke="var(--line-border)" strokeDasharray="3 3" fill="none" />
          <text x={tx} y={bottom + 18} textAnchor="middle">{number(dx.lo + t * (dx.hi - dx.lo), true)}</text>
          <text x={left - 9} y={ty + 3} textAnchor="end">{number(dy.lo + t * (dy.hi - dy.lo), true)}</text>
        </g>;
      })}
      <polyline fill="none" stroke={ink(0)} strokeWidth="1.3" points={[...pts, point(x.length - 1)].join(" ")} />
      {ticks.map((t) => {
        const i = Math.floor((x.length - 1) * t);
        return <circle key={t} cx={px(i)} cy={py(i)} r={3} fill={ink(1)}><title>{reading(report!.run.times[i], a.book.time.unit)}</title></circle>;
      })}
      <circle cx={px(step)} cy={py(step)} r={4.5} stroke={ink(0)} fill="var(--text-primary)" />
      <text x={(left + right) / 2} y={height - 5} textAnchor="middle">X · {label(active, x[step])}</text>
    </svg>
    <Input aria-label="Phase time" density="compact" type="range" min={0} max={x.length - 1} value={step} onChange={(e) => seek(Number(e.target.value))} />
  </div>;
}

function StockBalance({ path }: { path: string }) {
  const { a, report, plot } = useStudio();
  const unit = unitOf(a, path);
  const data = balance(a, report!, path);
  return <>
    <div className="st-block st-list">
      <h3>Stock balance · {describe(a, path)}</h3>
      <small>{path}</small>
      <dl className="st-pairs">
        <dt>Recorded change</dt><dd>{reading(data.change, unit)}</dd>
        <dt>Integrated flows</dt><dd>{reading(data.net, unit)}</dd>
        <dt>Residual</dt><dd>{reading(data.residual, unit)}</dd>
        <dt>From chart samples</dt><dd>{reading(data.sampled, unit)}</dd>
      </dl>
      <p>The balance uses {a.book.method.toUpperCase()} integration stages and counts delayed inflows at delivery. The sampled estimate can differ near rapid changes.</p>
    </div>
    <div className="st-block"><h3>Contributions</h3>
      {data.rows.map((r, i) => <div className="st-result" key={i}>
        <div><Pick path={r.flow} /><small>{r.incoming ? "Inflow" : "Outflow"}{r.delayed ? " · delayed" : ""}</small></div>
        <span>{reading(r.delivered, unit)}</span><Action onClick={() => plot(r.flow)}>Plot</Action>
      </div>)}
    </div>
  </>;
}
export function Behavior() {
  const { a, active, plot, report, seek, pin, reference, update, change } = useStudio();
  const [kind, mode] = useState("Time series");
  const [secondary, other] = useState("");
  const [method, solver] = useState(a.book.method);
  const { vars } = useChoices();
  const values = report?.run.series[active];
  const x = a.book.time;
  const unit = unitOf(a, active);
  const phase = kind === "Phase portrait";
  const choices = vars.filter((v) => v.value !== active && (phase || unitOf(a, v.value) === unit));
  const y = choices.some((v) => v.value === secondary) ? secondary : phase ?
    (choices.find((v) => a.variables.get(v.value)?.part.kind === "stock") ?? choices[0])?.value : "";
  const stocks = vars.filter((v) => a.variables.get(v.value)?.part.kind === "stock");
  const [stock, focus] = useState("");
  const chosen = stocks.find((v) => v.value === stock)?.value ?? stocks.find((v) => v.value === active)?.value ?? stocks[0]?.value;
  const ledger = kind === "Balances";
  return <div className="st-scroll">
    <Head title="Behavior" detail={values ? MODE_LABEL[classifyBehaviour(values)] + " · " + active : "Adjust the clock or review the system to simulate."}>
      <Action onClick={() => pin(reference ? undefined : report)} disabled={!report}>{reference ? "Clear baseline" : "Pin baseline"}</Action>
      <Action onClick={() => report && saveFile("fabric1-series.csv", csv(a, report), "text/csv")} disabled={!report}>Export CSV</Action>
      <Action onClick={() => change("Transition")}>Plan changes</Action>
      <Action onClick={() => change("Contributions")}>Explain change</Action>
      <Action onClick={() => change("Response")}>Shock response</Action>
      <Action onClick={() => change("Experiment")}>Experiment</Action>
    </Head>
    {toggleList(["Time series", "Phase portrait", "Balances"], kind, mode, "Behavior views")}
    <div className="st-two">
      <div>
        {!!values && !!report && <>
          <div className="st-block st-halves">
            <Menu label={phase ? "Horizontal axis" : "Variable"} value={active} choose={plot} options={vars} />
            {ledger ? <Menu label="Stock" value={chosen ?? ""} choose={focus} options={stocks} /> :
              <Menu label={phase ? "Vertical axis" : "Compare in same units"} value={y ?? ""} choose={other}
                options={[...(!phase ? [{ value: "", label: "None" }] : []), ...choices]} />}
          </div>
          {phase ? <Phase other={y ?? ""} /> : <Timeline large compare={ledger ? undefined : y} />}
          {ledger ? chosen ? <StockBalance path={chosen} /> : <div className="st-block">Add a stock to inspect its balance.</div> :
            <div className="st-block">
              <h3>Key readings</h3>
              {Object.entries({ start: 0, ...extremes(values), end: values.length - 1 }).map(([key, i]) =>
                <SurfaceButton key={key} surface="studioRow" onClick={() => seek(i)}>
                  <span>{key[0].toUpperCase() + key.slice(1)}</span><small>{reading(report.run.times[i], x.unit)}</small><strong>{reading(values[i], unit)}</strong>
                </SurfaceButton>)}
            </div>}
        </>}
      </div>
      <form className="st-block st-list" onSubmit={(e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const n = (k: string) => Number(fields.get(k));
        update(() => ({ ...a.book, method, sampledForcing:fields.get("sampled") ? true : undefined, time: { start: n("start"), stop: n("stop"), dt: n("dt"), unit: String(fields.get("unit")) }, seed: n("seed") }), "Simulation settings applied");
      }}>
        <h3>Simulation</h3>
        <Menu label="Integration method" options={METHODS.map((k) => ({ value: k, label: k === "rk4" ? "Runge–Kutta 4" : "Euler" }))}
          value={method} choose={(k) => solver(k as typeof method)} />
        <div className="st-halves">
          <Field label="Start" name="start" type="number" defaultValue={x.start} required />
          <Field label="Stop" name="stop" type="number" defaultValue={x.stop} required />
          <Field label="Step" name="dt" type="number" defaultValue={x.dt} required />
          <Field label="Unit" name="unit" defaultValue={x.unit} required />
        </div>
        <small>Changing a unit relabels the clock. Convert all rates and delays before switching units.</small>
        <label className="st-toggle"><Input type="checkbox" density="compact" name="sampled" defaultChecked={!!a.book.sampledForcing} />Sample steps and pulses at interval start</label>
        <small>Keep the switching time fixed throughout each integration interval. Align abrupt changes to the solver clock. Continuous time still advances at each stage.</small>
        <Field label="Random seed" type="number" step={1} min={0} name="seed" defaultValue={a.book.seed} required />
        <Action primary type="submit">Apply and simulate</Action>
        {!!report && <p>{report.run.times.length.toLocaleString("en-US")} observations per variable · {number(a.variables.size)} model elements</p>}
        {report?.run.problems.map((p, i) => <p key={i}>{p.message}</p>)}
      </form>
    </div>
  </div>;
}
