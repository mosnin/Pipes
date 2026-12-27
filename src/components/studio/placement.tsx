"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { useAction, useCloud, useRecord } from "@/components/cloud/data";
import { Action, canEdit, CloudLink, short } from "@/components/cloud/ui";
import { useShell } from "@/components/shell/preferences";
import { Input } from "@/components/ui/input";
import { SurfaceButton } from "@/components/ui/button";
import { canonicalJson } from "@/domain/runs/version";
import { loadPlan, maxFile, receipt, reproduce, solve } from "@/domain/studio/placement/record";
import { defaultPlacement, type Placement as Spec } from "@/domain/studio/placement/spec";
import { placementProof } from "@/domain/studio/placement/proof";
import type { PlacementResult } from "@/domain/studio/placement/search";
import type { Alternative } from "@/domain/studio/placement/replay";
import { CheckTabs } from "./checks";
import { message, number, reading, useStudio } from "./context";
import { Head, saveFile, toggleList } from "./controls";
import { Motion } from "./placement-chart";
import { Setup, label, price, site } from "./placement-setup";
import { Failures, Matrix, ranks } from "./placement-matrix";
import "./placement.css";

const statuses = { budget:"Over budget", candidate:"Candidate", inspect:"Check slopes", infeasible:"No coverage",
  unresolved:"No matching plan", limit:"Search limit" };
const choices = { initial:"Installed", structural:"Graph minimum", selected:"Selected plan", all:"Every available site" };
type Panel = "Response" | "State matrix" | "Outages";

function Review({ data, done }: { data: PlacementResult; done: () => void }) {
  const { a, saved, dirty, save } = useStudio();
  const { go, guest } = useCloud();
  const { submit, busy, error } = useAction();
  const [issue, warn] = useState("");
  const [working, set] = useState(false);
  const ready = !!saved && !dirty;
  const current = useRef<HTMLDivElement>(null);
  async function create() {
    if (busy || working) return;
    try {
      set(true); warn("");
      if (!ready) { await save(""); return; }
      const { expected, spec, source } = await receipt(a, data);
      if (saved !== source) throw new Error("Save the current model before requesting a review.");
      if (!current.current) return;
      const result = await submit("placement", { request: { expected, spec, source } });
      if (result && current.current) go("/systems?version=" + result.id);
    } catch (e) { warn(message(e)); }
    finally { set(false); }
  }
  return <div ref={current} className="st-block st-list pc-review">
    <h3>Create an independent review</h3>
    <p>Ask a team to reproduce the model, check cost and rank, and review each possible outage. A person reviews the findings.
      {guest && " The sample workspace keeps this in your tab."}</p>
    {!ready && <small>Save this model version first to pin the evidence.</small>}
    <div className="st-actions">
      <Action primary disabled={working || !!busy} onClick={create}>{working ? "Working…" : ready ? "Draft review system" : "Save model"}</Action>
      <Action onClick={done}>Cancel</Action>
    </div>
    {(error || issue) && <p role="alert">{error || issue}</p>}
  </div>;
}

function Results({ data, apply }: { data: PlacementResult; apply: (s: Spec) => void }) {
  const { change } = useStudio();
  const { spec, system, selected, structural, all, initial, status, graph } = data;
  const sensor = spec.kind === "sensor";
  const start: Alternative = structural && !structural.local.full && sensor && !spec.tolerate && !!selected ? "structural" : selected ? "selected" : all ? "all" : "initial";
  const [choice, choose] = useState<Alternative>(start);
  const pick = data[choice]!;
  const [lost, drop] = useState<string>();
  const [panel, visit] = useState<Panel>(() => sensor && pick.selected.length && !pick.local.full ? "Response" : "State matrix");
  const [showAll, reveal] = useState(false);
  const inspect = (next: Alternative) => {
    drop(undefined); choose(next); visit(sensor && data[next]?.selected.length && !data[next]?.local.full ? "Response" : "State matrix");
  };
  const completed = pick.losses.filter((r) => r.eligible).length;
  const active = pick.losses.find((r) => system.states[r.lost].path === lost);
  const rank = active?.rank ?? pick.local.rank;
  const unseen = active?.unseen ?? pick.topology.unseen;
  const shortage = active?.shortage ?? pick.topology.shortage;
  const direct = pick.selected.filter((i) => system.states[i].path !== lost);
  const hidden = sensor && rank < graph.n && direct.length > 0;
  const focus = selected ?? all ?? initial;
  const primary = focus.selected.map((i) => site(data,i)).join(", ");
  const views: Panel[] = hidden ? ["Response","State matrix","Outages"] : ["State matrix","Outages"];
  const first = sensor ? "Sensors" : "Actuators";
  const note = {
    candidate: spec.check === "structural" ? "Only the graph test is required. Check local rank separately." :
      "The plan passed the graph and local rank tests. Check physical limits separately.",
    inspect:"Opposite slopes or step sizes disagree. Inspect the highlighted connections before relying on this plan.",
    budget:"The minimum exceeds your budget by " + price(focus.shortfall) + ".",
    limit:"The graph minimum failed an additional test. A larger search exceeds the exact search limit. Reduce available sites or relax the extra constraints.",
    infeasible:"Even all available sites leave a missing path or an independent connection shortage.",
    unresolved:"No available combination passed the selected tests. Inspect all sites or change the access constraints."
  };
  return <>
    <div className="st-block pc-bar">
      {toggleList(["Sensors","Actuators"] as const,first,
        (v) => apply({ ...spec, kind: v === "Sensors" ? "sensor" : "actuator" }), "Channel type")}
      {toggleList(["Graph only","Check local rank"] as const, spec.check === "local" ? "Check local rank" : "Graph only",
        (v) => apply({ ...spec, check: v === "Graph only" ? "structural" : "local" }), "Placement requirement")}
      <label className="pc-loss st-toggle"><Input density="compact" type="checkbox" checked={!!spec.tolerate} onChange={(e) => apply({ ...spec, tolerate: e.target.checked ? 1 : 0 })} />
        Survive one outage</label>
    </div>
    <div className="pc-stats">
      <div><small>Graph minimum</small><strong>{structural ? price(structural.price) : "Infeasible"}</strong></div>
      <div><small>Selected cost</small><strong>{selected ? price(selected.price) : "—"}</strong></div>
      <div><small>Selected rank</small><strong>{selected ? ranks(selected.local.rank, graph.n) : "—"}</strong></div>
      <div><small>{sensor ? "Sensors" : "Actuators"}</small><strong>{selected?.selected.length ?? "—"}</strong></div>
      <div><small>Review</small><strong data-warn={status!=="candidate"}>{statuses[status]}</strong></div>
    </div>
    <div className="pc-main">
      <article>
        <section className="st-block st-list">
          <div className="st-strip"><h3>Compare layouts</h3><small>Added cost · Local rank</small></div>
          <div className="pc-layouts" role="group" aria-label="Layouts">
            {(["initial","structural","selected","all"] as const).map((key) => {
              const row = data[key];
              return row && <SurfaceButton key={key} aria-label={choices[key]} aria-pressed={choice === key} onClick={() => inspect(key)}>
                <span>{choices[key]}<small>{row.selected.length ? row.selected.map(label).join(", ") : "No channels"}</small></span>
                <span>{price(row.price)}<small data-warn={!row.local.full}>{ranks(row.local.rank,graph.n)}</small></span>
              </SurfaceButton>;
            })}
          </div>
          <div className="st-strip pc-status"><strong>{choices[choice]}{active && " · " + label(active.lost) + " offline"}</strong>
            <span data-warn={rank!==graph.n}>{rank===graph.n ? "Full local rank" :
              (graph.n-rank) + (graph.n - rank === 1 ? " direction " : " directions ") + (sensor ? "hidden" : "unreachable")}</span>
          </div>
          {active && <div className="st-strip"><small>All other channels remain in place.</small><Action onClick={() => drop(undefined)}>Restore channel</Action></div>}
          {toggleList(views, panel === "Response" && !hidden ? "State matrix" : panel,
            (v) => { visit(v); if (v==="State matrix") drop(undefined); }, "Placement evidence")}
        </section>
        {panel === "Response" && hidden ? <Motion key={choice + lost} data={data} choice={choice} lost={lost} /> :
          panel === "Outages" ? <Failures data={data} plan={pick} lost={lost} drop={drop} /> :
            <Matrix data={data} plan={pick} />}
      </article>
      <aside>
        <section className="st-block st-list">
          <div className="st-strip"><h3>{selected ? "Selected plan" : "Placement"}</h3><small>{spec.budget===undefined ? "No cap" : "Cap " + price(spec.budget)}</small></div>
          {selected && <strong>{primary}</strong>}
          <p data-warn={status!=="candidate"}>{note[status]}</p>
          {selected && choice!=="selected" && <Action onClick={() => inspect("selected")}>Inspect selected plan</Action>}
        </section>
        <section className="st-block st-list">
          <div className="st-strip"><h3>{choices[choice]}</h3><small>{direct.length} active</small></div>
          <div className="pc-pairs">
            <div>Reachable states<strong>{ranks(graph.n-unseen.length,graph.n)}</strong></div>
            <div>Independent matches<strong>{ranks(active?.matched ?? pick.topology.matched,graph.n)}</strong></div>
            <div>{sensor ? "Observable" : "Controllable"} rank<strong data-warn={rank!==graph.n}>{ranks(rank,graph.n)}</strong></div>
            <div>Outages passed<strong>{ranks(completed,pick.losses.length)}</strong></div>
          </div>
          {shortage && <p data-warn>{shortage.targets.map(label).join(", ")} need distinct connections from {shortage.choices.map(label).join(", ") || "no available state"}.</p>}
          {unseen.length > 0 && <p data-warn>Missing paths for {unseen.map(label).join(", ")}.</p>}
          {!pick.local.stable && <small data-warn>Rank differs across the two derivative tests.</small>}
          {system.states.slice(0, showAll ? graph.n : 8).map((s,i) => <div className="pc-reading" key={i}>
            <span><strong data-site={direct.includes(i)}>{label(i)} · {site(data,i)}</strong>
              <small>{s.path===lost ? "Offline" : s.hidden ? "Internal lag" : data.offers[i].status === "blocked" ? "Blocked" :
                direct.includes(i) ? (sensor ? "Measured" : "Actuated") : "No channel"}</small></span>
            <span>{s.hidden || data.offers[i].status === "blocked" ? "—" : data.offers[i].status==="installed" ? "Installed" : price(data.offers[i].price)}</span>
          </div>)}
          {graph.n>8 && <Action onClick={() => reveal(!showAll)}>{showAll ? "Show fewer" : "Show all " + graph.n}</Action>}
        </section>
        <section className="st-block st-list">
          <h3>Test conditions</h3>
          <div className="pc-pairs">
            <div>Operating time<strong>{reading(system.time,system.unit)}</strong></div>
            <div>Scaled drift<strong>{number(system.drift)} / {system.unit}</strong></div>
            <div>Rank tolerance<strong>{number(spec.tolerance)}</strong></div>
            <div>Uncertain slopes<strong data-warn={!!system.uncertain.length}>{system.uncertain.length}</strong></div>
          </div>
          <p>Frozen equations at one time, with controllers held out. {sensor ? "Ideal direct sensors." : "Ideal independent inputs to each chosen rate."} Noise, saturation and operating authority require separate review.</p>
          <div className="st-actions"><Action onClick={() => change("Response")}>Shock response</Action><Action onClick={() => change("Reliability")}>Reliability</Action></div>
        </section>
      </aside>
    </div>
  </>;
}

function Calculator({ start, version }: { start?: PlacementResult; version?: string }) {
  const { a, placement, keepPlacement, change, notify } = useStudio();
  const { guest } = useCloud();
  const { role } = useShell();
  const [editing, edit] = useState(false);
  const [review, show] = useState(false);
  const [files, toggle] = useState(false);
  const [issue, warn] = useState("");
  const top = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null);
  const [built, update] = useState((): { result?: PlacementResult; issue?: string } => {
    try { return { result: start ?? solve(a, placement?.book===a.book ? placement.spec : undefined) }; }
    catch(e) { return {issue:message(e)}; }
  });
  const data = built.result;
  const access = useRef<Partial<Record<Spec["kind"], Pick<Spec,"installed"|"blocked"|"prices">>>>({});
  const reset = () => { warn(""); show(false); toggle(false); top.current?.scrollTo(0,0); };
  const replace = (result: PlacementResult) => {
    keepPlacement({ book:a.book, spec:result.spec }); update({ result }); reset(); edit(false);
  };
  const apply = (spec: Spec) => {
    try {
      if (data && spec.kind !== data.spec.kind) {
        const { kind, installed, blocked, prices } = data.spec;
        access.current[kind] = { installed, blocked, prices };
        const ports = access.current[spec.kind] ?? { installed:[], blocked:[], prices:defaultPlacement(a).prices };
        replace(solve(a, { ...spec, ...ports }));
      } else replace(solve(a,spec));
    } catch(e) { warn(message(e)); top.current?.scrollTo(0,0); }
  };
  async function read(source?: File) {
    if (!source) return;
    try {
      if (source.size > maxFile) throw new Error("Choose a placement file up to 240 KiB.");
      const next = await loadPlan(a,await source.text());
      access.current = {};
      replace(next.result); notify("Placement reproduced from this model.");
    } catch(e) { warn(message(e)); }
  }
  async function download(proof: boolean) {
    if (!data) return;
    try {
      if (proof) saveFile("Placement.lean",placementProof(data),"text/plain");
      else saveFile("fabric1-placement.json",JSON.stringify(await receipt(a,data),null,2));
    } catch(e) { warn(message(e)); }
  }
  return <div ref={top} className="st-scroll pc">
    <CheckTabs />
    <Head title="Channel placement" detail={data ? a.root.name+" · "+data.graph.n+" states · "+data.system.arcs.length+" influences" : a.root.name}>
      {!editing && data && <>
        <Action onClick={() => { reset(); edit(true); }}>Edit plan</Action>
        <Action aria-expanded={files} onClick={() => { reset(); toggle(!files); }}>Files</Action>
        {(guest || canEdit(role)) && <Action primary={!review} aria-expanded={review} onClick={() => { reset(); show(!review); }}>Create review</Action>}
      </>}
      {editing && <Action onClick={() => { reset(); edit(false); }}>Close setup</Action>}
    </Head>
    {(issue || built.issue) && <div className="st-block st-list"><p role="alert">{issue || built.issue}</p>
      {!data && <div className="st-actions"><Action onClick={() => change("Response")}>Shock response</Action>
        <Action onClick={() => change("Library")}>Open library</Action></div>}</div>}
    {data && <>
      {version && <div className="st-block st-strip pc-pin">
        <small>{start===data ? "Reproduced review" : "Exploring a variation"}</small>
        <CloudLink className="ref" href={"/systems?version="+version}>Review system {short(version)}</CloudLink>
      </div>}
      {review && <Review data={data} done={() => show(false)} />}
      {files && <section className="st-block st-list">
        <div className="st-strip"><h3>Evidence files</h3>
          <div className="st-actions">
            <input hidden ref={file} type="file" aria-label="Placement replay file" accept=".json" onChange={e=>{void read(e.target.files?.[0]);e.target.value="";}} />
            <Action onClick={() => file.current?.click()}>Replay file</Action>
            <Action onClick={() => download(false)}>Export plan</Action>
            {data.certificate && <Action onClick={() => download(true)}>Lean proof</Action>}
            <Action onClick={() => { access.current = {}; replace(solve(a)); }}>Reset plan</Action>
          </div>
        </div>
        <small>Replay requires the original model. The Lean certificate covers the integer assignment for the graph minimum only.</small>
      </section>}
      {editing ? <Setup data={data} apply={apply} close={() => { reset(); edit(false); }} /> :
        <Results key={canonicalJson(data.spec)} data={data} apply={apply} />}
    </>}
  </div>;
}

export function Placement() {
  const { a, change, saved, dirty } = useStudio();
  const { params } = useCloud();
  const version = !dirty && saved && params.get("id")===saved ? params.get("placement") ?? "" : "";
  const result = useRecord("version",version);
  const origin = result.data?.placement;
  const checked = useSWR(origin && version ? ["placement-review",saved,version,origin.expected] : null,
    () => reproduce(a,{ source:origin!.source, spec:origin!.spec, expected:origin!.expected }), { shouldRetryOnError:false, revalidateOnFocus:false });
  const problem = result.error || checked.error || (version && result.data && !origin && new Error("Choose a placement review."));
  const unavailable = problem ? message(problem) : "";
  if (version && (problem || !checked.data)) return <div className="st-block st-list">
    {unavailable ? <><p role="alert">{unavailable}</p><Action onClick={() => change("Map")}>Open model</Action></> : <p role="status">Verifying placement…</p>}
  </div>;
  return <Calculator key={version} start={checked.data?.result} version={version || undefined} />;
}
