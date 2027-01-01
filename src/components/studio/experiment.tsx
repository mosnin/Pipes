"use client";

import { rows, settings, Conditions } from "./conditions";
import { Architecture } from "./architecture";
import { Schedules } from "./schedules";
import { scheduleJob } from "./schedule-job";
import { Resilience } from "./resilience";
import { stressNames } from "@/domain/studio/resilience/run";
import { Calibration } from "./calibration";
import { useEffect, useRef, useState } from "react";
import { Action, InputGroup, Progress } from "@/components/cloud/ui";
import { Input, Textarea } from "@/components/ui/input";
import { SurfaceButton } from "@/components/ui/button";
import { Add, Dismiss } from "@/components/ui/icon";
import { experiment, materialize, studySchema, type Candidate, type Progress as Turn, type Study, type StudyInput, type Trial } from "@/domain/studio/study";
import { diagnose, lookupPair, type Resolution } from "@/domain/studio/resolution";
import { screening } from "@/domain/studio/pairs";
import type { Assembly } from "@/domain/studio/assemble";
import { describe } from "@/domain/studio/projection";
import { CheckTabs } from "./checks";
import { Field, Head, Menu, useChoices } from "./controls";
import { message, number, reading, Tool, useStudio } from "./context";
import { TimingReplay } from "./timing-inspect";
import { missedTiming } from "@/domain/studio/temporal/summary";
import { Status } from "./inspector";

function suggestion(a: Assembly): StudyInput {
  const contact = "primary.cooling.pack.contact";
  if (a.timing?.some(p=>p.path==="recovery") && a.controls.has(contact) && a.controls.has("primary.cooling.fan")
      && a.book.scenarios?.some(s=>s.id==="recurring")) {
    return { exercise:"recurring", paired:true, axes:[{path:contact,values:[a.controls.get(contact)===14 ? 11 : 14]}],
      validation:[{"primary.cooling.fan":a.controls.get("primary.cooling.fan")===23 ? 24 : 23}] };
  }
  if (a.controls.has("reverse") && a.controls.has("primary.motor.armature.r") &&
      a.controls.has("shaft.load") && a.book.scenarios?.some((s)=>s.id==="recurring")) {
    const condition=(load:number)=>({"primary.motor.armature.r":.53,"shaft.load":load});
    return {exercise:"recurring",paired:true,axes:[{path:"reverse",values:[a.controls.get("reverse") ? 0 : 1]}],
      design:[condition(2.25)],validation:[condition(4)]};
  }
  const error=a.goals.findIndex((m)=>m.variable==="control.error_abs" && m.reading==="mean");
  if(error>=0 && a.controls.has("available") && a.controls.has("primary.motor.armature.r") &&
     a.controls.has("shaft.load") && a.book.scenarios?.some((s)=>s.id==="reactive"))
    return {exercise:"reactive",axes:[{path:"available",values:[a.controls.get("available") ? 0 : 1]}],
      objective:{reading:error,direction:"min"},validation:([{"shaft.load":4},{"primary.motor.armature.r":.53,"shaft.load":3.25}] as Record<string,number>[])
        .filter((row)=>Object.entries(row).some(([k,v])=>a.controls.get(k)!==v))};
  const current=a.goals.findIndex((g) => g.variable==="motor.armature.current" && g.reading==="maximum");
  if (a.controls.has("motor.limiter.ceiling") && a.book.scenarios?.some((s) => s.id==="cutout") && current>=0)
    return { exercise:"cutout",axes:[{path:"motor.limiter.ceiling",values:[42,44,46,48,50]}],
      objective:{reading:current,direction:"min"},
      validation:[{"shaft.load":2.9},{"motor.armature.r":.6},{"shaft.load":3.1,"motor.armature.r":.665}] };
  const link = a.root.wires.find((w) => w.to === "control.target" && w.from === "profile.target");
  if (link && a.controls.has("shaft.load")) return { response: { link: link.id, times: [.15, .3, .5, .7] },
    validation: [{ "shaft.load": 3 }, { "shaft.load": 4 }].filter((s) => s["shaft.load"] !== a.controls.get("shaft.load")) };
  if (a.controls.has("data.capacity") && a.controls.has("lab.base"))
    return { axes: [{ path: "data.capacity", values: [6, 7, 8] }],
      objective: a.goals.some((g) => g.variable === "replica.verified") ? { reading: a.goals.findIndex((g) => g.variable === "replica.verified"), direction: "max" } : undefined,
      validation: [{ "lab.base": 12 }, { "lab.base": 15 }].filter((s) => s["lab.base"] !== a.controls.get("lab.base")) };
  if (a.controls.has("dispatch.gain") && a.controls.has("district.event"))
    return { axes: [{ path: "dispatch.gain", values: [12, 18, 24, 30] }], validation: [{ "district.event": 190 }, { "district.event": 210 }] };
  if (a.controls.has("budget.ads") && a.controls.has("support.contact"))
    return { axes: [{ path: "budget.ads", values: [3500, 5000, 6500] }], validation: [{ "support.contact": .7 }] };
  return {};
}
export function candidateLabel(a: Assembly, c: Candidate) {
  if (!c.id) return "Baseline";
  if(c.architecture) return "Design "+c.id+" · "+c.architecture.cost+" units";
  const values = Object.entries(c.settings).map(([k, x]) => describe(a, k) + " " + number(x));
  if (c.response) values.push("Filter " + reading(c.response.time, a.book.time.unit));
  return values.join(" · ");
}
const metricName=(data:Study,a:Assembly,k:number)=>a.goals[k]?.name??
  (data.resilience?stressNames[k-a.goals.length]:"Failure probability");
function list(text: string) {
  const pieces = text.trim().split(/[\s,]+/);
  if (!pieces.length || pieces.some((x) => !x || !Number.isFinite(Number(x)))) throw new Error("Separate numbers with commas.");
  return pieces.map(Number);
}

function Setup({ start, busy }: { start: (spec: StudyInput) => void; busy: boolean }) {
  const { a, study, notify, exercise } = useStudio();
  const choices = useChoices();
  const seed = study?.spec ?? suggestion(a);
  const [script,selectScript]=useState(study ? study.spec.exercise ?? "" : exercise || seed.exercise || "");
  const [shift,changeShift]=useState(String(seed.maxEventShift ?? a.book.time.dt));
  const [axes, setAxes] = useState((seed.axes ?? []).map((item) => ({ path: item.path, values: item.values.join(", ") })));
  const [link, chooseLink] = useState(seed.response?.link ?? "");
  const [times, setTimes] = useState(seed.response?.times.join(", ") ?? "");
  const [design,train]=useState(() => rows(seed.design ?? [{}]));
  const [reserved,hold]=useState(() => rows(seed.validation));
  const [initial,reset]=useState(String(seed.response?.initial ?? 0));
  const [objective, goal] = useState(seed.objective?.reading.toString() ?? "");
  const [direction, prefer] = useState<"max" | "min">(seed.objective?.direction ?? "min");
  const [paired, pair] = useState(!!seed.paired);
  const [finer, repeat] = useState(seed.finer ?? true);
  const [advanced, toggle] = useState(false);
  const [source, edit] = useState(JSON.stringify({ ...seed,exercise:script || undefined }, null, 2));
  const [drift, bound] = useState(String((seed.maxDrift ?? .01) * 100));
  const signals = a.wires.filter((w) => !w.implicit && w.kind !== "material" && w.to.includes("."));
  function form(): StudyInput {
    return {
        ...(script ? { exercise:script, ...(finer ? { maxEventShift:Number(shift) } : {}) } : {}),
        ...(paired && finer ? {paired:true} : {}),
        axes: axes.map((axis) => ({ path: axis.path, values: list(axis.values) })),
        response: link ? { link, times: list(times),initial:Number(initial) } : undefined,
        design: design.length ? settings(design) : [{}],validation: settings(reserved),
        objective: objective ? { reading: Number(objective), direction } : undefined, finer, maxDrift: Number(drift) / 100
    };
  }
  function submit() {
    try {
      if (advanced && source.length > 200000) throw new Error("Choose a smaller study.");
      start(studySchema.parse(advanced ? JSON.parse(source) : form()));
    } catch (e) { notify(message(e), true); }
  }
  return <form className="st-block st-list" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <div className="st-strip"><h3>Design choices</h3><Action onClick={() => {
      if (advanced) { toggle(false); return; }
      try { edit(JSON.stringify(form(), null, 2)); toggle(true); }
      catch (e) { notify(message(e), true); }
    }}>{advanced ? "Back to form" : "Edit JSON"}</Action></div>
    {advanced ? <>
      <InputGroup label="Experiment JSON" description="Use design and validation arrays for multiple conditions. Going back restores the form.">
        <Textarea aria-label="Experiment JSON" density="compact" value={source} rows={22} onChange={(e) => edit(e.target.value)} />
      </InputGroup>
      <p>Axes vary adjustable parameters. Give design and validation different conditions. maxDrift is a fraction, so 0.01 means 1%.</p>
    </> : <>
    {!!a.book.scenarios?.length && <Menu label="Scenario" value={script} choose={selectScript}
      options={[{value:"",label:"No events"},...a.book.scenarios.map((v) => ({value:v.id,label:v.name}))]} />}
    {axes.map((axis, i) => <div key={i} className="st-axis">
      <div className="st-strip"><small>Parameter {i + 1}</small>
        <Tool title={"Remove parameter " + (i + 1)} onClick={() => setAxes(axes.filter((_, k) => k !== i))}><Dismiss /></Tool></div>
      <Menu label="Parameter" value={axis.path} choose={(path) => setAxes(axes.map((v, k) => k === i ? { path, values: String(a.controls.get(path)) } : v))}
        options={choices.controls} />
      <Field label="Values" value={axis.values} required onChange={(e) => setAxes(axes.map((v, k) => k === i ? { ...axis, values: e.target.value } : v))} />
    </div>)}
    <Action disabled={axes.length >= Math.min(6, a.controls.size)} onClick={() => {
      const key = choices.controls.find((p) => !axes.some((x) => x.path === p.value))?.value;
      if (key) setAxes([...axes, { path: key, values: String(a.controls.get(key)) }]);
    }}><Add />Parameter</Action>
    <Menu label="Insert a response system" value={link} choose={chooseLink}
      options={[{ value: "", label: "Keep topology" }, ...signals.map((w) => ({ value: w.id, label: (w.label ? w.label + " · " : "") + w.id + " → " + w.to }))]} />
    {link && <Field label={"Time constants (" + a.book.time.unit + ")"} value={times} onChange={(e) => setTimes(e.target.value)} required
      help="Each alternative adds a first-order filter. The baseline keeps the original link." />}
    {link && <Field label="Initial filter output" type="number" required value={initial} onChange={(e) => reset(e.target.value)} />}
    <Menu label="Objective after constraints" options={[{ value: "", label: "Meet targets" }, ...a.goals.map((x, i) => ({
      value: String(i), label: x.name + " · " + x.variable
    }))]} value={objective} choose={goal} />
    {objective && <Menu label="Prefer" value={direction} choose={(v) => prefer(v as "min" | "max")}
      options={[{ value: "min", label: "Lower worst value" }, { value: "max", label: "Higher worst value" }]} />}
    <h3>Validation</h3>
    <p>Rank candidates on design cases. Test the selection separately on each reserved case.</p>
    <details open={design.length>1 || !!design[0]?.length}>
      <summary>{design.length || 1} design {design.length>1 ? "cases" : "case"}</summary>
      <div className="st-list">
        {!design.length && <p>Using the nominal settings.</p>}
        <Conditions kind="Design" cases={design} set={train} axes={axes} />
      </div>
    </details>
    <details open={reserved.length===0}>
      <summary>{reserved.length} reserved {reserved.length===1 ? "case" : "cases"}</summary>
      <div className="st-list">
        <Conditions kind="Reserved" cases={reserved} set={hold} axes={axes} />
      </div>
    </details>
    <label className="st-toggle"><Input type="checkbox" density="compact" checked={finer} onChange={(e) => repeat(e.target.checked)} />Recheck at half the time step</label>
    {finer && <label className="st-toggle"><Input type="checkbox" density="compact" checked={paired} onChange={(e) => pair(e.target.checked)} />Compare every candidate at both steps</label>}
    {finer && paired && <small>Rank by failed pairs first. Recheck both the original and selected designs on held-out cases.</small>}
    {finer && script && <Field label={"Maximum event shift (" + a.book.time.unit + ")"} type="number" min={0} required value={shift} onChange={(e) => changeShift(e.target.value)} />}
    {finer && <Field label="Maximum drift (%)" type="number" min={0} max={200} required value={drift} onChange={(e) => bound(e.target.value)} />}
    </>}
    <Action primary type="submit" disabled={busy || !a.variables.size}>Compare designs</Action>
  </form>;
}

function HeldOut({data,active,open}:{data:Study;active:Trial;open:(row:Trial)=>void}) {
  const { a }=useStudio();
  const split=data.spec.design.length;
  const review=data.comparison;
  if(!review || !data.spec.validation.length) return null;
  const lookup=(id:number,i:number)=>data.trials.find(t=>t.candidate===id && t.phase==="finer" && t.scenario===split+i)!;
  const conditions=data.spec.validation.map((settings,i)=>{
    const trial=lookup(data.selected,i);
    const unstable=review.uncertain.includes(i), worse=review.regressions.includes(i);
    const duplicate=review.repeatedTraces?.includes(i);
    return {i,settings,trial,unstable,worse,duplicate,ok:!!trial.pair?.ok && !unstable && !worse && !duplicate};
  });
  const held=conditions.filter(c=>!c.ok);
  return <details open={!!held.length} className="st-list">
    <summary>Held out · {conditions.length-held.length} of {conditions.length} comparisons passed</summary>
    {conditions.map(c=><div key={c.i} className="st-result">
      <div>Case {c.i+1} · {c.duplicate ? "Repeated trace" : c.unstable ? "Baseline unstable" : c.worse ? "Regression" : c.ok ? "Passed" : "Check "+c.trial.pair?.reasons.join(", ")}
        <small>{Object.entries(c.settings).map(([k,v])=>describe(a,k)+" "+number(v)).join(" · ") || "Nominal"}</small>
      </div>
      <div className="st-strip">
        {!!data.selected && <Action aria-pressed={active===lookup(0,c.i)} onClick={()=>open(lookup(0,c.i))}>Baseline</Action>}
        <Action aria-pressed={active===c.trial} onClick={()=>open(c.trial)}>{data.selected ? "Selection" : "Baseline"}</Action>
      </div>
    </div>)}
  </details>;
}

function Screening({ data, active, open }: { data: Study; active: Trial; open: (row: Trial) => void }) {
  const { a }=useStudio();
  const rows=screening(data);
  const review=data.comparison;
  if (!rows || !review) return null;
  return <div className="st-block st-list">
    <div className="st-strip"><h3>Two-step comparison</h3><small>Design cases</small></div>
    <p>Select a design to inspect its first disagreement. Each pair must meet the targets at both steps
      and stay within {number(100*data.spec.maxDrift)}% drift{data.spec.exercise ? " and "+reading(review.tolerance,a.book.time.unit)+" event shift" : ""}.</p>
    <div className="st-runs">
      <div className="st-run-line st-muted"><strong>Design</strong><span>Drift</span><span>{data.spec.exercise ? "Shift" : ""}</span><span>Pass</span><span /></div>
      {rows.map(r=>{
        const first = data.trials[r.first ?? -1] ?? data.trials.find(t=>t.candidate===r.id && t.phase==="finer")!;
        return <SurfaceButton key={r.id} surface="studioTrial" aria-pressed={active.candidate===r.id} onClick={()=>open(first)}>
          <span>{candidateLabel(a,data.candidates[r.id])}<small>{r.reason ? "Check "+r.reason : "Within tolerance"}{data.selected===r.id && " · Selected"}</small></span>
          <span>{r.reason==="calculation" ? "–" : number(100*r.drift)+"%"}</span>
          <span>{r.changed ? "Order" : r.shift===undefined || r.reason==="calculation" ? "" : number(r.shift)}</span>
          <span>{r.pass}/{r.total}</span><Status value={r.pass===r.total} />
        </SurfaceButton>;
      })}
    </div>
    <HeldOut data={data} active={active} open={open} />
    {!!review.uncertain.length && <p>Baseline could not be reproduced for held-out cases {review.uncertain.map(i=>i+1).join(", ")}.</p>}
    {!!review.regressions.length && <p>Selection scored worse on held-out cases {review.regressions.map(i=>i+1).join(", ")}.</p>}
  </div>;
}

function ResolutionCheck({data,index}:{data:Study;index:number}) {
  const { a, notify }=useStudio();
  const [result,show]=useState<Resolution>();
  const [busy,pending]=useState(false);
  async function run() {
    pending(true);
    await new Promise<void>(resume=>window.setTimeout(resume,20));
    try { show(diagnose(a,data,index)); }
    catch(error) { notify(message(error),true); }
    finally { pending(false); }
  }
  if(!result) return <Action disabled={busy} onClick={run}>{busy ? "Checking…" : "Check a third step"}</Action>;
  const current=result.refined;
  const first=result.original.firstEvent;
  const script=a.book.scenarios?.find(x=>x.id===data.spec.exercise);
  const stamp=(event:[number,number,number] | null)=>event ?
    (script?.commands[event[0]]?.event ?? String(event[0]))+" "+(event[1]===1 ? "fired" : event[1]===0 ? "blocked" : "unavailable")+" at "+reading(event[2],a.book.time.unit) :
      "No event";
  return <div className="st-list" role="region" aria-label="Third step diagnosis">
    <div className="st-strip"><strong>Third step</strong><Action onClick={()=>show(undefined)}>Close check</Action></div>
    <p>{reading(result.steps[1],a.book.time.unit)} compared with {reading(result.steps[2],a.book.time.unit)} · {result.samples} samples.
       {result.fixedSampling===false && " The controller also samples more often."}
       {result.period!==undefined && " The controller still samples every "+reading(result.period,a.book.time.unit)+"."}</p>
    {result.timing && <p>Third step · {result.timing.missed} of {result.timing.total} timing contracts unresolved.</p>}
    {first && <p>First difference in the original pair at event {first.index+1}. {stamp(first.from)} → {stamp(first.to)}.</p>}
    <div className="st-strip"><strong>{current.ok ? "Within tolerance at finer steps" : "Still unresolved at finer steps"}</strong><Status value={current.ok} /></div>
    {current.reading!==undefined && current.drift!==undefined && <div className="st-result">
      <div>{metricName(data,a,current.reading)}<small>Largest drift</small></div><span>{number(100*current.drift)}%</span>
    </div>}
    {current.firstEvent && <p>First change at event {current.firstEvent.index+1}. {stamp(current.firstEvent.from)} → {stamp(current.firstEvent.to)}.</p>}
    {current.shift!==undefined && <p>Maximum event shift {reading(current.shift,a.book.time.unit)}.</p>}
    {!current.ok && <p>Check {current.reasons.join(", ")}.</p>}
    <small>This diagnostic leaves the recorded decision unchanged.</small>
  </div>;
}

function PairDetail({ data, row }:{ data:Study; row:Trial }) {
  const { a, report }=useStudio();
  if (!data.spec.paired) return null;
  const {phase,index,base,fine}=lookupPair(data,row);
  const pair=fine?.pair;
  if (!base || !fine || !pair) return null;
  const k=pair.reading, unit=k===undefined ? undefined : report?.readings[k]?.unit;
  return <div className="st-list" aria-live="polite">
    <div className="st-strip"><strong>{phase==="design" ? "Design" : "Held-out"} case {index+1}</strong><Status value={pair.ok} /></div>
    {pair.signal && <div className="st-result"><div>Prediction drift<small>Fraction of signal tolerance</small></div>
      <span>{number(100*pair.signal.drift)}%</span></div>}
    {!pair.ok && <p>Pair failed on {pair.reasons.join(", ")}.</p>}
    {k!==undefined && pair.drift!==undefined && <div className="st-result">
      <div>{metricName(data,a,k)}<small>Largest drift · {number(100*pair.drift)}%</small></div>
      <span>{reading(base.observations[k],unit)}<small>Half step · {reading(fine.observations[k],unit)}</small></span>
    </div>}
    {pair.step!==undefined && <p>Event order or outcome changed at step {pair.step+1}.</p>}
    {pair.shift!==undefined && <p>Largest event shift for this pair was {reading(pair.shift,a.book.time.unit)}.</p>}
    {!base.error && !fine.error && <ResolutionCheck data={data} index={data.trials.indexOf(fine)} key={data.trials.indexOf(fine)} />}
  </div>;
}

function TrialRows({ data, active, open }: { data: Study; active: Trial; open: (row: Trial) => void }) {
  const { a } = useStudio();
  const [metric, setMetric] = useState(String(data.spec.objective?.reading ?? data.trials.find((r) => r.candidate === data.selected && r.breaches.length)?.breaches[0] ?? data.trials.find((r) => r.breaches.length)?.breaches[0] ?? Math.max(0, a.goals.findIndex((m) => m.max !== undefined))));
  const controls = (r: Trial) => r.phase === "validation" ? data.spec.validation[r.scenario] :
    r.phase === "design" ? data.spec.design[r.scenario] : [...data.spec.design, ...data.spec.validation][r.scenario];
  return <div className="st-block">
    <div className="st-strip"><h3>Decision log</h3>
      <small>{data.trials.length} runs</small></div>
    {(!!a.goals.length || !!data.resilience || !!data.candidates[0].architecture?.checks) && <Menu label="Compare" value={metric} choose={setMetric}
      options={[...a.goals.map((m, i) => ({ value: String(i), label: m.name + " · " + m.variable })),
        ...(data.resilience?stressNames.map((label,i)=>({value:String(a.goals.length+i),label})):[]),
        ...(data.candidates[0].architecture?.risk!==undefined ? [{value:String(a.goals.length),label:"Failure probability"}]:[])]} />}
    {(["design", "validation", "finer"] as const).map((phase) => {
      const rows = data.trials.filter((t) => t.phase === phase);
      return !!rows.length && <div className="st-runs" key={phase}>
        <div className="st-run-line st-muted"><strong>{phase === "design" ? "Design" : phase === "validation" ? "Held out" : "Half step"}</strong><span>Value</span><span>Targets</span><span>Issues</span><span /></div>
        {rows.map((row, i) => <SurfaceButton key={i} surface="studioTrial" onClick={() => open(row)} aria-pressed={active === row}>
          <span><span>{candidateLabel(a, data.candidates[row.candidate])}</span>
            <small>{Object.entries(controls(row)).map(([k, x]) => describe(a, k) + " " + number(x)).join(" · ") || "Nominal"}</small></span>
          <span>{number(row.observations[Number(metric)], true)}</span>
          <span>{row.passed}/{row.tested}</span>
          <span>{row.error ? "Error" : row.unsafe + row.budgets + row.missing + row.breaches.length + missedTiming(row) +
            (row.events?.misses.length ?? 0) + (row.events?.violations ?? 0) +
            (row.pair?.reasons.filter(x=>x!=="criteria").length ?? 0)}</span>
          <Status value={row.pair?.ok ?? row.complete} />
        </SurfaceButton>)}
      </div>;
    })}
  </div>;
}

function Results({ data }: { data: Study }) {
  const { a, report, update, change, notify } = useStudio();
  const [index, setIndex] = useState(-1);
  const row = data.trials[index] ?? data.trials.find((r) => r.candidate === data.selected && r.pair?.ok===false) ??
    data.trials.find((r) => r.candidate === data.selected && !r.complete) ??
    data.trials.find((r) => r.candidate === data.selected)!;
  const choice = data.candidates[row.candidate];
  const detail=useRef<HTMLDivElement>(null);
  function inspect(r:Trial) {
    setIndex(data.trials.indexOf(r));
    window.requestAnimationFrame(()=>detail.current?.scrollIntoView({block:"center"}));
  }
  const verdict = data.confirmed ? "Passed reserved conditions" : !data.safe ? "Unresolved conditions" : !data.improved ? "Keep baseline" : "Unconfirmed design";
  function apply() {
    if (update(() => materialize(a, choice), "Applied as a draft. Original readings pinned for comparison.", "Map", "")) notify("Draft updated. Undo restores the previous system.");
  }
  return <div>
    <div className="st-block st-list">
      <div className="st-strip"><h3>{verdict}</h3><Action onClick={() => change("Evidence")}>Export evidence</Action></div>
      {!!data.reducedTiming?.length && <details open>
        <summary>Confirmation withheld · fewer activations</summary>
        <p>The selected design exercised a condition less often than the baseline. Check both signals and replay the missing cases.</p>
        {data.reducedTiming.slice(0,8).map((v,i)=><div className="st-result" key={i}><div>
          {a.timing?.[v.contract].path} · {a.timing?.[v.contract].contract.rows.filter(r=>r.op==="implies")[v.condition]?.id}
          <small>{v.phase} · case {v.scenario+1}</small></div><strong>{v.before} → {v.after}</strong></div>)}
        {data.reducedTiming.length > 8 && <p>First eight shown. Export evidence for all conditions.</p>}
      </details>}
      {data.fit && <Action onClick={()=>change("Calibration")}>Inspect signal fit</Action>}
      {data.search && <Action onClick={()=>change("Architecture")}>Inspect architectures</Action>}
      <p>{candidateLabel(a, data.candidates[data.selected])} ranked first on design cases. {data.spec.validation.length ?
        "Reserved cases tested the selection without changing the ranking." : "No cases were reserved."}
        {data.largestDrift !== undefined && " The largest change at half step was " + number(100 * data.largestDrift) + "%."}</p>
    </div>
    <Screening data={data} active={row} open={inspect} />
    <div className="st-block st-list">
      {data.verification && <div className="st-list">
        <div className="st-strip"><h3>Controller checks</h3><Status value={data.verification.ok} /></div>
        <p>{data.verification.passed} of {data.verification.rules} rules passed · {data.verification.states} reachable · {data.verification.deadlocks} deadlocks</p>
        {data.verification.sameSequence === false && <p>Event order, count or outcome changed at half step.</p>}
        {data.verification.sameSequence && <p>Same event sequence. Largest shift {reading(data.verification.maxShift,a.book.time.unit)}. Allowed {reading(data.verification.tolerance,a.book.time.unit)}.</p>}
        <Action onClick={() => change("States")}>Review state rules</Action>
      </div>}
      {a.network && !data.verification && <div className="st-strip"><span>State rules are checked separately.</span><Action onClick={() => change("States")}>Check states</Action></div>}
      <div className="st-strip" ref={detail}><h3>{candidateLabel(a, choice)}</h3><small>{row.phase} · {row.samples} samples</small></div>
      <PairDetail data={data} row={row} />
      {row.error ? <p role="alert">{row.error}</p> : <>
        {row.breaches.map((k) => <p key={k}>{metricName(data,a,k)} outside target · {reading(row.observations[k], report?.readings[k]?.unit)}</p>)}
        {row.reserves.map((r, i) => <p key={i}>{a.book.pools?.[i]?.name} · {r.peak} / {r.limit} {a.book.pools?.[i]?.unit}</p>)}
        {row.negatives.map((path) => <p key={path}>{path} went below zero.</p>)}
        {row.timing && <details open><summary>Timing · {row.timing.length-missedTiming(row)} of {row.timing.length} passed</summary>
          {row.timing.map(([state,tick,count,failed,,,inactive],k)=><div key={k} className="st-result" data-issue={state!=="pass"}>
            <div>{a.timing?.[k]?.path}<small>{count} activations · {failed} missed · {inactive} inactive
              {tick!==null && " · critical tick "+tick}</small></div><strong>{state}</strong></div>)}
        </details>}
        {row.timing && <TimingReplay key={data.trials.indexOf(row)} study={data} index={data.trials.indexOf(row)}/>}
        {row.events && <details><summary>{row.events.fired} events · {row.events.blocked} blocked · {row.events.misses.length} unmet expectations · {row.events.violations} safety violations</summary>
          {row.events.steps.map(([id,outcome,time],i) => <div className="st-result" key={i}>
            <div>{a.book.scenarios?.find((s) => s.id===data.spec.exercise)?.commands[id]?.event ?? id}
              <small>{reading(time,a.book.time.unit)}</small></div>
            <span>{outcome===1 ? "Fired" : outcome===0 ? "Blocked" : "Unavailable"}</span>
          </div>)}
        </details>}
        {row.fit && <p>{row.fit.missed} of {row.fit.predicted.length} predictions outside sensor tolerance · Normalized RMSE {number(row.fit.rmse)}</p>}
        {!!row.missing && <p>Missing resource declarations.</p>}
        {row.complete && <p>All simulation targets met at this step.</p>}
        <details><summary>All measurements</summary>
          {row.observations.map((v, i) => <div className="st-result" key={i}><div>{metricName(data,a,i)}<small>{a.goals[i]?.variable??(data.resilience?"Scaled distance":"Per mission")}</small></div>
            <span>{reading(v, report?.readings[i]?.unit)}</span></div>)}
        </details>
        {!!choice.id && <Action onClick={apply}>Apply design as draft</Action>}
      </>}
    </div>
    <TrialRows data={data} active={row} open={inspect} />
  </div>;
}

export function Experiment() {
  const { a, study, remember, notify, mode, change } = useStudio();
  const [progress, show] = useState<Turn>();
  const scroll = useRef<HTMLDivElement>(null);
  const cancel = useRef(false);
  const active = useRef<ReturnType<typeof scheduleJob> | null>(null);
  function stop() {
    cancel.current = true;
    active.current?.cancel();
  }
  useEffect(() => () => { stop(); }, [a, mode]);
  async function start(spec: StudyInput) {
    if (progress || active.current) return false;
    notify("");
    cancel.current = false;
    try {
      if (spec.schedules && typeof Worker !== "undefined") {
        const { lanes, slots, prefix, candidate } = spec.schedules;
        const total = lanes.length ** (slots - (prefix?.length ?? 0)) * (candidate ? 2 : 1) * (spec.finer ? 2 : 1);
        show({ index: 0, total, phase: "validation" });
        const job = scheduleJob({ book: a.book, spec }, show);
        active.current = job;
        const value = await job.result;
        if (cancel.current || !value) return false;
        remember(value);
        requestAnimationFrame(() => scroll.current?.scrollTo({ top: 0 }));
        return true;
      }
      const run = experiment(a, spec);
      for (;;) {
        const next = run.next();
        if (next.done) {
          remember(next.value);
          requestAnimationFrame(() => scroll.current?.scrollTo({ top: 0 }));
          return true;
        }
        show(next.value);
        await new Promise((resolve) => setTimeout(resolve, 12));
        if (cancel.current) { return false; }
      }
    } catch (e) { notify(message(e), true); return false; }
    finally { active.current = null; show(undefined); }
  }
  return <div className="st-scroll" ref={scroll}>
    <CheckTabs />
    {mode==="Schedules" ? <Schedules start={start} progress={progress} stop={stop}/>:mode==="Resilience" ? <Resilience start={start} progress={progress} stop={stop}/>:mode==="Calibration" ? <Calibration start={start} progress={progress} stop={stop}/>:mode==="Architecture" ? <Architecture start={start} progress={progress} stop={stop}/>:<>
    <Head title="Design experiment" detail="Compare parameter sets and structural changes. Keep the original and reserve operating conditions before ranking.">
      {progress && <><Progress value={progress.index} total={progress.total} label={progress.phase} /><Action onClick={stop}>Stop</Action></>}
    </Head>
    <div className="st-two st-experiment" data-editing={!study}>
      {study && !study.schedules && !progress ? <Results data={study} /> : <div className="st-block st-list">
        <h3>{progress ? "Running " + progress.phase + " cases" : "Decision rule"}</h3>
        <p>When comparing every candidate at both steps, prefer the fewest failed pairs. Then use the same ranking across both steps.</p>
        <p>First avoid simulation errors, then minimize the worst and total number of violations. Break ties by the size of the shortfalls, then by the chosen objective. Prefer smaller relative changes on a tie. Confirmation needs held-out cases without regressions and a half-step replay within the drift limit.</p>
        <p>Confirmation requires a change, defined targets, complete resource declarations and at least one held-out condition. With a scenario, the controller must pass all state checks and replay the same events within the timing tolerance. Each selected run must pass, including any half-step checks. The held-out comparison must be at least as good as the original.</p>
        {!!a.timing?.length && <>
          <h3>Timing requirements</h3>
          <p>Every selected case must pass. A missed deadline, an open window or an inactive condition blocks confirmation.
            Each sampled condition must fire at least as often as it did for the same baseline case and step.</p>
          {a.timing.map(p=><div key={p.path} className="st-result">
            <div>{p.contract.name}<small>{p.path}</small></div><span>{p.horizon} ticks</span>
          </div>)}
        </>}
        <h3>Baseline · {a.root.name}</h3>
        {a.goals.filter((m) => m.min !== undefined || m.max !== undefined).map((m, i) => <div key={i} className="st-result"><div>{m.name}<small>{m.variable}</small></div>
          <span>{m.min !== undefined && "≥ " + number(m.min)} {m.max !== undefined && "≤ " + number(m.max)}</span></div>)}
        {a.book.pools?.map((p) => <div className="st-result" key={p.id}><div>{p.name}</div><span>≤ {p.limit} {p.unit}</span></div>)}
      </div>}
      {study?.schedules ? <div className="st-block st-list">
        <h3>Schedule comparison</h3>
        <p>{study.schedules.orders} orders · {study.trials.length} simulations</p>
        <Action onClick={()=>change("Schedules")}>Inspect schedules</Action>
        <Action onClick={()=>remember(undefined)}>Start a new experiment</Action>
      </div> : study?.resilience ? <div className="st-block st-list">
        <h3>Resilience search</h3>
        <p>{study.resilience.simulations} simulations · {study.resilience.history.length} challenges. Inspect signed changes and the reserved cases in Resilience.</p>
        <Action onClick={()=>change("Resilience")}>Compare responses</Action>
        <Action onClick={()=>remember(undefined)}>Start a new experiment</Action>
      </div> : study?.search ? <div className="st-block st-list">
        <h3>Architecture search</h3><small>{study.search.evaluated} of {study.search.affordable} affordable designs</small>
        <p>The decision log covers every sampled design. Compare costs, placements and risk in Architecture.</p>
        <Action onClick={()=>change("Architecture")}>Compare architectures</Action>
        <Action onClick={()=>remember(undefined)}>Start a new experiment</Action>
      </div> : <Setup start={start} busy={!!progress} />}
    </div></>}
  </div>;
}
