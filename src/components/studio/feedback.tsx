"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action, Filter } from "@/components/cloud/ui";
import type { Loop, CausalLink } from "@/domain/dynamics/loops";
import { describe } from "@/domain/studio/projection";
import { within } from "@/domain/studio/format";
import { unitOf } from "@/domain/studio/evaluate";
import { Head, toggleList } from "./controls";
import { ink, number, Pick, reading, useStudio } from "./context";
import { Spark } from "./plot";

const words = { B: "Balancing", R: "Reinforcing", "?": "Unknown sign" };
const paint = { B: 0, R: 2, "?": 1 };
function Ring({ loop, links }: { loop: Loop; links: Map<string, CausalLink> }) {
  const { a, report, step, select } = useStudio();
  const count = loop.nodes.length;
  const h = Math.max(335, 115 + count * 28);
  const cx = 320, cy = h / 2, rx = 151, ry = cy - 55;
  const angle = (i: number) => Math.PI * 2 * (i + (count % 2 ? 0 : .5)) / count - Math.PI / 2;
  const x = (t: number) => Math.cos(t) * rx + cx;
  const y = (t: number) => Math.sin(t) * ry + cy;
  return <svg className="st-ring" viewBox={"0 0 640 " + h} role="group" aria-label={"Loop " + loop.label}>
    <defs><marker id="st-causal-tip" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7" fill="var(--text-tertiary)" /></marker></defs>
    <text x={cx} y={cy} textAnchor="middle" style={{ fill: ink(paint[loop.polarity]), fontSize: "23px" }}>{loop.label}</text>
    <text x={cx} y={cy + 22} textAnchor="middle">{words[loop.polarity]}</text>
    {loop.nodes.map((key, i) => {
      const t = angle(i), end = angle(i + 1), m = (t + end) / 2;
      const l = links.get(loop.links[i])!;
      const name = describe(a, key);
      const align = Math.cos(t);
      const anchor = align < -.24 ? "end" : align > .24 ? "start" : "middle";
      const px = x(t) + (anchor === "middle" ? 0 : align < 0 ? -16 : 16);
      const py = y(t) + (anchor === "middle" ? (Math.sin(t) < 0 ? -30 : 24) : -2);
      const arc = "M" + x(t + .08) + "," + y(t + .08) + " A" + rx + "," + ry + " 0 " + (count === 1 ? "1" : "0") + " 1 " + x(end - .08) + "," + y(end - .08);
      return <g key={key}>
        <path d={arc} stroke="var(--text-tertiary)" fill="none" strokeWidth={1.45}
          strokeDasharray={l.delayed ? "4 3" : undefined} markerEnd="url(#st-causal-tip)" />
        <circle cx={x(m)} cy={y(m)} r={10} fill="var(--surface-canvas)" />
        <text x={x(m)} y={y(m)+5} textAnchor="middle" style={{ fill: ink(l.polarity === "-" ? 4 : l.polarity === "+" ? 3 : 1), fontSize: 17 }}>
          {l.polarity === "-" ? "−" : l.polarity}</text>
        <g role="button" tabIndex={0} aria-label={"Inspect " + key} onClick={() => select(key)}
          onKeyDown={(e) => { if (e.key === "Enter") select(key); }}>
          <circle r={5.5} cx={x(t)} cy={y(t)} fill={ink(paint[loop.polarity])}/>
          <text x={px} y={py} textAnchor={anchor} style={{ fill: "var(--text-primary)" }}>{name.length > 20 ? name.slice(0, 18) + "…" : name}</text>
          <text x={px} y={py + 16} textAnchor={anchor}>{reading(report?.run.series[key]?.[step], unitOf(a, key), true)}</text>
          <title>{key}</title>
        </g>
      </g>;
    })}
  </svg>;
}

export function Feedback() {
  const { a, report, scope, seek, time, plot, change } = useStudio();
  const [filter, query] = useState("");
  const [kind, mode] = useState("All");
  const [active, inspect] = useState("");
  const links = new Map(report?.feedback.links.map((l) => [l.id, l]));
  const loops = report?.feedback.loops.filter((l) => l.nodes.some((n) => within(n, scope.path))) ?? [];
  const options = loops.filter((l) => (kind === "All" || (kind === "Delayed" ? l.hasDelay : words[l.polarity] === kind))
    && [l.label, ...l.nodes, ...l.nodes.map((k) => describe(a,k))].join(" ").toLowerCase().includes(filter.toLowerCase()));
  const windows = report?.dominance?.windows ?? [];
  const likely = windows.find((w) => w.start <= time && time < w.end) ?? windows.at(-1);
  const ordered = [...options].sort((l, r) => Math.abs(likely?.shares[r.id] ?? 0) - Math.abs(likely?.shares[l.id] ?? 0));
  const picked = options.find((l) => l.id === active) ?? ordered[0];
  return <div className="st-scroll">
    <Head title={loops.length + (loops.length === 1 ? " feedback loop" : " feedback loops")}
      detail={report?.feedback.truncated ? "Enumeration reached its limit. The loops shown are a subset." :
        "Loops touching " + scope.name + " · " + loops.filter((l) => l.hasDelay).length + " delayed"}>
      {toggleList(["All", "Balancing", "Reinforcing", "Delayed"], kind, mode, "Feedback filters")}
      <Action onClick={()=>change("Placement")}>Placement</Action>
      <Action onClick={()=>change("Response")}>Shock response</Action>
      <Action onClick={()=>change("Stability")}>Stability</Action>
    </Head>
    <div className="st-two">
      <div>
        {picked ? <>
          <div className="st-block">
            <div className="st-strip"><h3>{picked.label} · {picked.length} links</h3>
              <small>{reading(time, a.book.time.unit)}{picked.hasDelay ? " · dashed arcs include a delay" : ""}</small>
            </div>
            <Ring loop={picked} links={links} />
          </div>
          <div className="st-block">
            <div className="st-strip"><h3>Influence over time</h3><small>Loop share · {picked.label}</small></div>
            {!windows.length ? <p>Shorten the simulation or reduce the number of loops to estimate changes in influence.</p> : <>
              <div className="st-influence">{windows.map((w) => {
                const share = Math.abs(w.shares[picked.id] ?? 0);
                const label = number(w.start) + "–" + reading(w.end, a.book.time.unit) + " · " + number(share * 100) + "%";
                return <SurfaceButton key={w.start} title={label} aria-label={label} aria-pressed={likely === w}
                  onClick={() => { inspect(picked.id); seek(Math.round(((w.start + w.end) / 2 - a.book.time.start) / a.book.time.dt)); }}>
                  <span style={{ height: Math.max(.02, share) * 100 + "%", background: ink(paint[picked.polarity]) }} />
                  <small>{number(w.start, true)}</small>
                </SurfaceButton>;
              })}</div>
              <p>{number(Math.abs(likely?.shares[picked.id] ?? 0) * 100)}% average signed share in magnitude for the selected window. Estimates use changes in the simulated variables and can vary with the time step.</p>
              <div className="st-inline">
                {report?.dominance?.phases.filter((p) => loops.find((l) => l.id === p.loop)).map((p) =>
                  <Action key={p.start} onClick={() => { inspect(p.loop); mode("All"); query(""); seek(Math.round((p.start - a.book.time.start) / a.book.time.dt)); }}>
                    {p.label} · {number(p.start)}–{reading(p.end, a.book.time.unit)}
                  </Action>)}
              </div>
            </>}
          </div>
          <div className="st-block"><h3>Causal path</h3>
            {picked.links.map((id) => {
              const l = links.get(id)!;
              const w = a.wires.find((w) => w.id === id);
              return <div key={id} className="st-result">
                <div><Pick path={l.from} /> → <Pick path={l.to} />
                  <small>{l.material ? "Flow effect" : w?.polarity && w.polarity !== "?" ? "Declared" : l.polarity === "?" ? "Unknown" : "Inferred"}
                    {" · " + l.polarity}{l.delayed && w?.delay ? " · delay " + reading(w.delay.time, a.book.time.unit) : ""}</small></div>
                <Spark index={paint[picked.polarity]} values={report?.run.series[l.to]} />
                <Action onClick={() => { plot(l.to); change("Behavior"); }}>Plot</Action>
              </div>;
            })}
          </div>
        </> : <div className="st-block"><p>{!report ? "Resolve the simulation errors to analyze feedback." :
          !loops.length ? "No closed causal paths found here. Select a wider boundary or inspect open dependencies." : "No matching feedback loops."}</p>
          <div className="st-actions"><Action onClick={() => change("Matrix")}>Dependencies</Action></div></div>}
      </div>
      <div className="st-block st-list">
        <div className="st-strip"><h3>By influence</h3><small>{ordered.length} loops</small></div>
        <Filter label="Find a loop or variable" value={filter} change={query} />
        <div className="st-loop-list">
          {ordered.map((l) => <SurfaceButton surface="studioRow" aria-pressed={l === picked} key={l.id} onClick={() => inspect(l.id)}>
            <span style={{ color: ink(paint[l.polarity]) }}>{l.label}</span>
            <span className="st-clip">{describe(a, l.nodes[0])}
              <small>{l.length} links{l.hasDelay ? " · delay" : ""}</small></span>
            <span>{likely ? number(Math.abs(likely.shares[l.id]) * 100, true) + "%" : words[l.polarity]}</span>
          </SurfaceButton>)}
        </div>
        <p>Balancing loops oppose a change. Reinforcing loops amplify it. An unresolved sign leaves polarity unknown.</p>
      </div>
    </div>
  </div>;
}
