"use client";

import { useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Overview } from "@/domain/cloud/overview";
import type { Version } from "@/domain/cloud/records";
import { reviewSignal } from "@/domain/cloud/cutoff-study";
import { feedbackExit } from "@/domain/cloud/feedback";
import { cutoffSchema, CASE_LIMIT, TRIAL_LIMIT, eligibleOutputs, maximumCost, testable, graders, type BenchmarkSpec } from "@/domain/cloud/benchmark";
import { familySchema, heldOut, normalizeFamily } from "@/domain/cloud/agreement";
import { remainingTests } from "@/domain/cloud/testing";
import { thresholdSchema, thresholdTarget, type Thresholds } from "@/domain/cloud/threshold-study";
import { shortRule, thresholdOps } from "./field-rule";
import { useTestTime } from "./test-access";
import { useAction, useCloud, useRecord } from "./data";
import { Action, canEdit, CloudLink, CloudTitle, cost, Facts, InputGroup, Jump, Loading, Notice, Quiet, Section, short, time } from "./ui";

const home = "/evaluations?view=answers";
const page = (id: string) => "/evaluations?benchmark=" + id;
const names = { route: "Selected route", text: "Exact text", label: "Label, ignore case", number: "Number", json: "JSON value" };
const label = (version: string, data: Overview) => (data.versions.find((v) => v.id === version)?.name ?? "System") + " / " + short(version);

export function AnswerTests({ data }: { data: Overview }) {
  const { go, exampleBenchmark } = useCloud();
  const tests = useRecord("benchmarks");
  const at = useTestTime();
  const [error, setError] = useState("");
  if (!tests.data) return <Loading error={tests.error} retry={tests.mutate} />;
  const available = data.versions.some((v) => (v.state === "published" || remainingTests(v, at) > 0) && v.testable !== false);
  return <>
    <Section title="Registered tests" actions={<>
      {exampleBenchmark && <Action onClick={() => void exampleBenchmark().then((id) => go(page(id))).catch((e) => setError(e.message))}>Run sample comparison</Action>}
      {canEdit(data.workspace.role) && <Jump primary href={available ? "/evaluations?new=test" : "/systems"}>{available ? "New answer test" : "Choose a system"}</Jump>}
    </>}>
      {error && <div className="cloud-pad"><Notice>{error}</Notice></div>}
      {tests.data.length ? <div className="cloud-table"><table><thead><tr>
        <th>Test</th><th>Version</th><th>Cases</th><th>Projects</th><th>Max cost</th><th>Registered</th>
      </tr></thead><tbody>{tests.data.map((t) => <tr key={t.id}>
        <td><CloudLink href={page(t.id)}>{t.name}</CloudLink><small className="summary">{t.agreement ? "Case families" : t.retestOf ? "Parent comparison" : t.cutoffs ? "Review cutoffs" : t.thresholds ? "Field rule" : names[t.grader]} / {t.repetitions}×</small></td>
        <td>{label(t.version, data)}{t.baseline && <small className="summary">vs. {short(t.baseline)}</small>}</td>
        <td>{t.cases}</td><td>{t.trials}</td><td>{cost(t.maxCostMicros)}</td><td>{time(t.createdAt)}</td>
      </tr>)}</tbody></table></div> : <Quiet>No tests yet. Choose a published or test-only version with read-only agent tasks to grade its answers.
        {exampleBenchmark && " Run the sample to compare two support routers in this tab."}</Quiet>}
    </Section>
    <Section title="Case families" actions={exampleBenchmark && (
      <Action onClick={() => void exampleBenchmark("agreement").then(id=>go(page(id))).catch(e=>setError(e.message))}>Try 96 routing trials</Action>
    )}>
      <Quiet>Do more correct answers mean better coverage? Group related inputs, compare two versions and check for regressions on separate incidents.</Quiet>
    </Section>
    <Section title="Route voting" actions={exampleBenchmark && (
      <Action onClick={() => void exampleBenchmark("votes").then((id) => go(page(id))).catch((e) => setError(e.message))}>Try 60 simulated decisions</Action>
    )}>
      <Quiet>Test an entry decision with at least 12 cases and 3 or 5 repetitions. Replay stops at a strict majority.
        Compare the added calls with corrected mistakes before drafting a change.</Quiet>
    </Section>
    <Section title="Field rules" actions={exampleBenchmark && (
      <Action onClick={() => void exampleBenchmark("threshold").then((id) => go(page(id))).catch((e) => setError(e.message))}>Try 24 invoice decisions</Action>
    )}>
      <Quiet>Test whether a number in the input can choose between two routes without a model call.
        Set the thresholds first. Half the cases check the selected rule.</Quiet>
    </Section>
    <Section title="How grading works">
      <Quiet>Fix the inputs, expected answers, versions and spending limit before dispatch. Each input runs on both versions when you select a baseline.
        The report counts how often a version gets every repetition right. Failed and canceled projects count as misses.</Quiet>
    </Section>
  </>;
}

function PickOutput({ version, value, change, label, grader }: { grader: BenchmarkSpec["grader"]; version?: Version; value: string; change: (v: string) => void; label: string }) {
  if (!version || !testable(version.plan)) return null;
  return <InputGroup label={label}><Select size="sm" aria-label={label} value={value} onValueChange={change}
    options={eligibleOutputs(version.plan, grader).map((t) => ({ value: t.id, label: t.title }))} /></InputGroup>;
}

function defaultTask(v: Version | undefined, grader: BenchmarkSpec["grader"]) {
  if (grader !== "route" && v?.hierarchy?.feedback) return feedbackExit(v.hierarchy.feedback);
  return v ? eligibleOutputs(v.plan, grader).at(-1)?.id ?? "" : "";
}

function FreshShipments({version,left}:{version:Version; left:number}) {
  const { compareDispatch, dispatchInput, go }=useCloud();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  if (!compareDispatch || !dispatchInput?.(version.id)) return null;
  const run=async()=>{
    setError(""); setBusy(true);
    try { go(page(await compareDispatch(version.id))); }
    catch(err){ setError(err instanceof Error?err.message:"Could not run the shipment comparison."); }
    finally { setBusy(false); }
  };
  const short=version.state==="testing" && left<12;
  return <div className="cloud-form">
    <strong>Second shipment sample</strong>
    <small>Run a separate test of 12 new simulated shipments on each version. This uses 12 candidate projects. The form below is for your own cases.</small>
    <div><Action primary type="button" onClick={run} disabled={busy || short}>{busy?"Comparing…":"Compare 12 new shipments"}</Action></div>
    {short && <small>This sample needs 12 test projects. You can register fewer cases below.</small>}
    <Notice>{error}</Notice>
  </div>;
}

export function NewAnswerTest({ data, target }: { data: Overview; target?: string }) {
  const { go, guest } = useCloud();
  const { submit, busy, error, clear } = useAction();
  const at = useTestTime();
  const options = data.versions.filter((v) => (v.state === "published" || remainingTests(v, at) > 0) && v.testable !== false)
    .map((v) => ({ value: v.id, label: label(v.id, data) + (v.testing ? " · Test only" : ""), temporary: !!v.testing }));
  const initial = data.versions.find((v) => v.id === target && options.some((o) => o.value === target));
  const cut = initial?.cutoff;
  const origin = initial?.voting ?? initial?.threshold ?? (cut && { task:cut.output });
  const paired = origin && options.some((o) => !o.temporary && o.value === initial?.parent);
  const [version, setVersion] = useState(initial?.id ?? options[0]?.value ?? "");
  const [baseline, setBaseline] = useState(paired ? initial!.parent! : "");
  const [task, setTask] = useState(origin?.task ?? "");
  const [otherTask, setOtherTask] = useState(paired ? origin.task : "");
  const [name, setName] = useState(paired ? (cut ? "Review comparison / " : "Route comparison / ") + short(initial!.id) : "");
  const [grader, setGrader] = useState<BenchmarkSpec["grader"]>(cut?.grader ?? (origin ? "route" : "label"));
  const [tolerance, setTolerance] = useState(String(cut?.tolerance ?? 0));
  const [alternatives, setAlternatives] = useState("");
  const [study, setStudy] = useState("");
  const [field, setField] = useState("");
  const [op, setOp] = useState<Thresholds["op"]>("gte");
  const [values, setValues] = useState("");
  const [repetitions, setRepetitions] = useState(1);
  const [cases, setCases] = useState<BenchmarkSpec["cases"]>([{ input: "", expected: "" }]);
  const [grouped,setGrouped]=useState(false);
  const [reference,setReference]=useState<"registered"|"reviewed">("registered");
  const [minimum,setMinimum]=useState("80");
  const familyKeys=[...new Set(cases.map(c=>normalizeFamily(c.family??"")).filter(Boolean))];
  const held=familyKeys.filter(heldOut).length;
  const familyIssue=!grouped?"":!baseline?"Choose a published baseline for the family comparison.":
    cases.some(c=>!familySchema.safeParse(c.family).success)?"Give every case a private family key.":
    familyKeys.length<2?"Use at least two independent families.":
    !/^\d{1,3}$/.test(minimum)||Number(minimum)>100?"Enter a whole percentage from 0 to 100.":"";
  const [importError, setImportError] = useState("");
  const candidate = useRecord("version", version);
  const control = useRecord("version", baseline);
  const output = task || defaultTask(candidate.data, grader);
  const baselineOutput = otherTask || defaultTask(control.data, grader);
  const routes = grader === "route" ? candidate.data?.plan.tasks.find((t) => t.id === output)?.routes : undefined;
  const count = cases.length * repetitions;
  const total = count * (baseline ? 2 : 1);
  const candidateCap = count * (candidate.data ? maximumCost(candidate.data.plan) : 0);
  const baselineCap = count * (control.data ? maximumCost(control.data.plan) : 0);
  const cap = candidateCap + baselineCap;
  const review = candidate.data?.cutoff;
  const compareReview = !!review && review.parent === baseline && review.output === output && output === baselineOutput &&
    review.grader === grader && (review.tolerance ?? 0) === (grader === "number" ? Number(tolerance) : 0);
  const followUp = compareReview || grader === "route" && !!baseline && candidate.data?.parent === baseline &&
    (candidate.data.voting ?? candidate.data.threshold)?.task === output && output === baselineOutput;
  const unavailable = candidate.data && !testable(candidate.data.plan) || control.data && !testable(control.data.plan);
  const incomplete = !candidate.data || !!baseline && !control.data || !name.trim() || !output || !!baseline && !baselineOutput || cases.some((c) => !c.expected.trim() || !c.input.trim());
  const checks = new Set(cases.map((c) => c.input.trim()));
  const window = candidate.data?.testing;
  const left = candidate.data ? remainingTests(candidate.data, at) : 0;
  const key = version + "/" + output;
  const f = candidate.data?.hierarchy?.feedback;
  const signal = !grouped && !compareReview && grader !== "route" && f && output === feedbackExit(f) ? reviewSignal(f) : undefined;
  const studying = signal && study === key;
  const cutoffs = studying ? cutoffSchema.safeParse(alternatives.split(",").map(s =>
    /^-?\d+$/.test(s.trim()) ? Number(s) : NaN)).data : undefined;
  const cutoffIssue = studying && (!cutoffs || cutoffs.includes(signal.value) || new Set(cutoffs).size !== cutoffs.length)
    ? "Choose 1 to 12 different whole numbers. Leave out the current cutoff." : "";
  const eligible = !grouped && routes && !baseline && candidate.data && thresholdTarget(candidate.data.plan, output);
  const testingRule = eligible && study === key;
  const numbers = values.split(",").map((s) => /^-?\d+$/.test(s.trim()) ? Number(s) : NaN);
  const thresholds = testingRule ? thresholdSchema.safeParse({ field, op, values: numbers }).data : undefined;
  const ruleIssue = !testingRule ? "" : cases.length < 16 ? "Include 16 to 64 cases with distinct field values." :
    !thresholds || new Set(numbers).size !== numbers.length ? "Enter a field path and 1 to 12 distinct whole numbers." : "";
  const problem = window && count > left ? "Reduce cases or repetitions to fit the remaining project allowance." :
    grader === "route" && candidate.data && (!routes || (baseline && control.data && !baselineOutput))
    ? "Choose a version with a decision on every path." :
    routes && cases.some((c) => c.expected.trim() && !routes.includes(c.expected.trim()))
      ? "Choose a declared route name for each case." : unavailable ? "Choose versions without external actions or workflow tasks." : total > TRIAL_LIMIT
    ? "Reduce repetitions or cases to stay within 120 projects." : !incomplete && checks.size < cases.length ? "Each input must be unique." : familyIssue || ruleIssue || cutoffIssue;
  const update = (i: number, change: Partial<BenchmarkSpec["cases"][number]>) => {
    clear();
    setCases(cases.map((c, j) => i === j ? { ...c, ...change } : c));
  };
  const readFile = async (file: File) => {
    try {
      if (file.size > 220_000) throw new Error();
      const rows: unknown = JSON.parse(await file.text());
      if (!Array.isArray(rows) || !rows.length || rows.length > CASE_LIMIT) throw new Error();
      const families=typeof rows[0]?.family==="string";
      if(rows.some(r=>typeof r?.input!=="string"||typeof r?.expected!=="string"||
        Object.keys(r).length!==(families?3:2)||(families&&!familySchema.safeParse(r.family).success)))throw new Error();
      clear();
      setCases(rows);
      setGrouped(families);
      setReference("registered");
      if(families)setStudy("");
      setImportError("");
    } catch { setImportError("Use 1 to 64 rows with input and expected strings. Include a family string on every row or none. Limit the file to 220 KB."); }
  };
  async function register() {
    const spec = { name, version, output, grader, repetitions,
      cases:grouped?cases:cases.map(({input,expected})=>({input,expected})),
      ...(grouped?{agreement:{reference,minimum:Number(minimum)}}:{}), ...(thresholds ? { thresholds } : {}), ...(cutoffs ? { cutoffs } : {}),
      ...(baseline ? { baseline, baselineOutput } : {}), ...(grader === "number" ? { tolerance: Number(tolerance) } : {}) };
    const info = await submit("register", { spec });
    if (info) go(page(info.id));
  }
  if (target && !initial) return <Quiet>
    The requested version is unavailable for testing. Check its publication or test authorization in this workspace.{" "}
    <CloudLink className="ref" href={home}>All tests</CloudLink>
  </Quiet>;
  if (!options.length || !canEdit(data.workspace.role)) return <Quiet>An editor needs to authorize tests or publish a read-only system first. <CloudLink className="ref" href="/systems">Systems</CloudLink></Quiet>;
  return <form onSubmit={(e) => { e.preventDefault(); if (!busy && !problem && !incomplete) void register(); }}>
    <CloudTitle title="New answer test" subline="Fix the test conditions now. Launch projects separately.">
      <Jump href={home}>Cancel</Jump>
      <Action type="submit" primary disabled={!!busy || !!problem || incomplete}>{busy ? "Registering…" : "Register test"}</Action>
    </CloudTitle>
    <div className="cloud-split">
      <div>
        <div className="cloud-pad cloud-form">
          <InputGroup label="Test name"><Input density="compact" placeholder="Support routing accuracy" maxLength={100} required value={name} onChange={(e) => setName(e.target.value)} /></InputGroup>
          <div className="test-pair">
            <InputGroup label="Version"><Select size="sm" aria-label="Version" value={version} options={options}
              onValueChange={(v) => { setVersion(v); setStudy(""); setTask(""); if (v === baseline) { setBaseline(""); setOtherTask(""); } }} /></InputGroup>
            <PickOutput grader={grader} label="Answer task" version={candidate.data} value={output} change={(t) => { setTask(t); setStudy(""); }} />
            <InputGroup label="Baseline"><Select size="sm" aria-label="Baseline" value={baseline} onValueChange={(v) => { setBaseline(v); setStudy(""); setOtherTask(""); }}
              options={[{ value: "", label: "No comparison" }, ...options.filter((v) => !v.temporary && v.value !== version)]} /></InputGroup>
            <PickOutput grader={grader} label="Baseline answer task" version={control.data} value={baselineOutput} change={setOtherTask} />
          </div>
          {window && <p className="quiet">Test only · {left} candidate {left === 1 ? "project" : "projects"} left until {time(window.expiresAt)}.
            Registration does not reserve slots.</p>}
          {origin && version === initial?.id && !paired && <p className="quiet">The parent needs to be published to compare fresh cases.</p>}
          {followUp && <p className="quiet">Use new cases from the traffic you expect. Both versions will see the same inputs.
            Reusing selection or confirmation cases can inflate the measured improvement.</p>}
          {compareReview && guest && candidate.data && <FreshShipments version={candidate.data} left={left}/>}
          <label className="flex items-center gap-2"><Input density="compact" type="checkbox" checked={grouped}
            onChange={e=>{ setGrouped(e.target.checked); setStudy(""); clear(); }} /> Compare case families</label>
          {grouped && <>
            <p className="quiet">Use one private key for every variation of the same incident. Both versions run all cases.
              A family passes when every answer matches across all repetitions.</p>
            <div className="test-pair">
              <InputGroup label="Reference answers"><Select size="sm" aria-label="Reference answers" value={reference}
                onValueChange={v=>{setReference(v as typeof reference); clear();}}
                options={[{value:"registered",label:"As registered"},{value:"reviewed",label:"Independently reviewed"}]} /></InputGroup>
              <InputGroup label="Minimum reliability (%)"><Input density="compact" aria-label="Minimum reliability (%)"
                type="number" min={0} max={100} step={1} value={minimum} required
                onChange={e=>{setMinimum(e.target.value); clear();}} /></InputGroup>
            </div>
            <small>“Independently reviewed” is your declaration. The minimum applies to the lower 95% Wilson bound on holdout families.</small>
            <p className="quiet" role="status">{familyKeys.length} families · {familyKeys.length-held} development · {held} holdout</p>
            <small>Keep keys stable. Aim for at least 2 development and 6 holdout families.
              A fixed split keeps related examples together. Reserve new cases for a final check.</small>
          </>}
          {signal && <label className="flex items-center gap-2"><Input density="compact" type="checkbox" checked={!!studying}
            onChange={(e) => { setStudy(e.target.checked ? key : ""); clear(); }} /> Compare review cutoffs</label>}
          {studying && <InputGroup label="Alternative cutoffs"
            description={"Current rule · "+shortRule(signal)+". Enter up to 12 other whole numbers, separated by commas."}>
            <Input density="compact" aria-label="Alternative cutoffs" required maxLength={260} value={alternatives}
              placeholder="−2, 1, 4" onChange={(e)=>{ setAlternatives(e.target.value.replaceAll("−","-")); clear(); }}/>
          </InputGroup>}
          {studying && <small>Only rounds the team actually runs can be scored. At least eight distinct inputs are needed to suggest a draft.</small>}
          {routes && <small>Grade the selected route. Enter the exact label for each case. Available routes are {routes.join(", ")}.</small>}
          {eligible && <label className="flex items-center gap-2"><Input density="compact" type="checkbox" checked={study === key}
            onChange={(e) => { setStudy(e.target.checked ? key : ""); clear(); }} /> Test a field rule</label>}
          {routes?.length === 2 && !eligible && !baseline && !candidate.data?.plan.tasks.find((t) => t.id === output)?.rule &&
            <small>To test a field rule, choose a single-call entry agent with no skills. In Input sharing, withhold its answer from every dependent task.</small>}
          {testingRule && routes && <>
            <div className="test-pair">
              <InputGroup label="Input field"><Input density="compact" required maxLength={192} value={field} placeholder="invoice.amount"
                onChange={(e) => { setField(e.target.value); clear(); }} /></InputGroup>
              <InputGroup label="Comparison"><Select size="sm" aria-label="Comparison" options={thresholdOps} value={op}
                onValueChange={(v) => { setOp(v as Thresholds["op"]); clear(); }} /></InputGroup>
            </div>
            <InputGroup label="Thresholds" description="Separate up to 12 whole numbers with commas. Only these values can become a rule.">
              <Input density="compact" aria-label="Thresholds" required maxLength={260} value={values} placeholder="800, 1000, 1200"
                onChange={(e) => { setValues(e.target.value); clear(); }} />
            </InputGroup>
            <small>A match selects <code>{routes[0]}</code>. Otherwise the rule selects <code>{routes[1]}</code>.
              Use 16 or more distinct whole numbers in JSON inputs. Sort by value and include each route at least three times in both odd and even positions.</small>
          </>}
          <Notice>{candidate.error?.message ?? control.error?.message}</Notice>
        </div>
        <Section title={"Cases / " + cases.length} actions={<Action disabled={cases.length === CASE_LIMIT}
          onClick={() => setCases([...cases, { input: "", expected: "" }])}>Add case</Action>}>
          {cases.map((item, i) => <div className={grouped?"test-row family-fields":"test-row"} key={i}>
            <small>{i + 1}</small>
            <InputGroup label="Input"><Textarea density="compact" rows={2} aria-label={"Input " + (i + 1)} required maxLength={16384}
              value={item.input} onChange={(e) => update(i, { input: e.target.value })} /></InputGroup>
            <InputGroup label={routes ? "Expected route" : "Expected answer"}>{routes ?
              <Select size="sm" placeholder="Choose a route" aria-label={"Expected route " + (i + 1)} value={item.expected}
                options={routes.map((value) => ({ value, label: value }))} onValueChange={(value) => update(i, { expected: value })} />
              : <Textarea density="compact" rows={2} aria-label={"Expected answer " + (i + 1)} required maxLength={2048}
              value={item.expected} onChange={(e) => update(i, { expected: e.target.value })} />}</InputGroup>
            {grouped && <InputGroup label="Family key"><Input density="compact" aria-label={"Family key "+(i+1)}
              placeholder="incident-12" autoComplete="off" maxLength={80} required value={item.family??""}
              onChange={e=>update(i,{family:e.target.value})} /></InputGroup>}
            <Action aria-label={"Remove case " + (i + 1)} disabled={cases.length === 1} onClick={() => setCases(cases.filter((_, j) => i !== j))}>Remove</Action>
          </div>)}
          <details className="cloud-pad"><summary>Import cases</summary><div className="cloud-form pt-3">
            <InputGroup label="Replace the current cases with a JSON array" description={'[{"input":"Missing invoice","expected":"Billing"}] · Add a "family" key to all rows to compare families.'}>
              <Input density="compact" type="file" accept="application/json,.json" onChange={(e) => {
                if (e.target.files?.[0]) void readFile(e.target.files[0]); e.target.value = "";
              }} />
            </InputGroup>
          </div></details>
          {importError&&<div className="cloud-pad"><Notice>{importError}</Notice></div>}
        </Section>
      </div>
      <aside className="cloud-panel">
        <h2>Grading</h2>
        <InputGroup label="Match"><Select size="sm" aria-label="Match" value={grader} onValueChange={(v) => { setGrader(v as BenchmarkSpec["grader"]); setStudy(""); setTask(""); setOtherTask(""); clear(); }}
          options={graders.map((g) => ({ value: g, label: names[g] }))} /></InputGroup>
        {grader === "number" && <InputGroup label="Absolute tolerance"><Input density="compact" type="number" min={0} step="any" value={tolerance} required onChange={(e) => setTolerance(e.target.value)} /></InputGroup>}
        <InputGroup label="Repetitions per case"><Select size="sm" aria-label="Repetitions per case" value={String(repetitions)}
          onValueChange={(v) => setRepetitions(Number(v))} options={[1, 2, 3, 4, 5].map((v) => ({ value: String(v), label: String(v) }))} /></InputGroup>
        <Facts values={baseline ? [
          ["Projects", total], ["Candidate cap", candidate.data ? cost(candidateCap) : "…"],
          ["Baseline cap", control.data ? cost(baselineCap) : "…"], ["Max cost", candidate.data && control.data ? cost(cap) : "…"]
        ] : [["Projects", total], ["Max cost", candidate.data ? cost(cap) : "…"]]} />
        <p className="quiet">{guest ? "This sample runs in the current tab. Use fictional data." : "Workers see case inputs. Reference answers stay on the server. Use synthetic or approved examples."}</p>
        <p className="quiet">Use read-only agents and optional human approvals. The baseline must be published. The cost ceiling includes retries and votes.</p>
        <Notice>{problem || error}</Notice>
      </aside>
    </div>
  </form>;
}
