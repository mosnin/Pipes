"use client";

import { useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Overview } from "@/domain/cloud/overview";
import type { Version } from "@/domain/cloud/records";
import { CASE_LIMIT, TRIAL_LIMIT, eligibleOutputs, maximumCost, testable, graders, type BenchmarkSpec } from "@/domain/cloud/benchmark";
import { useAction, useCloud, useRecord } from "./data";
import { Action, canEdit, CloudLink, CloudTitle, cost, Facts, InputGroup, Jump, Loading, Notice, Quiet, Section, short, time } from "./ui";

const home = "/evaluations?view=answers";
const page = (id: string) => "/evaluations?benchmark=" + id;
const names = { route: "Selected route", text: "Exact text", label: "Label, ignore case", number: "Number", json: "JSON value" };
const label = (version: string, data: Overview) => (data.versions.find((v) => v.id === version)?.name ?? "System") + " / " + short(version);

export function AnswerTests({ data }: { data: Overview }) {
  const { go, exampleBenchmark } = useCloud();
  const tests = useRecord("benchmarks");
  const [error, setError] = useState("");
  if (!tests.data) return <Loading error={tests.error} retry={tests.mutate} />;
  const available = data.versions.some((v) => v.state === "published" && v.testable !== false);
  return <>
    <Section title="Registered tests" actions={<>
      {exampleBenchmark && <Action onClick={() => void exampleBenchmark().then((id) => go(page(id))).catch((e) => setError(e.message))}>Run sample comparison</Action>}
      {canEdit(data.workspace.role) && <Jump primary href={available ? "/evaluations?new=test" : "/systems"}>{available ? "New answer test" : "Choose a system"}</Jump>}
    </>}>
      {error && <div className="cloud-pad"><Notice>{error}</Notice></div>}
      {tests.data.length ? <div className="cloud-table"><table><thead><tr>
        <th>Test</th><th>Version</th><th>Cases</th><th>Projects</th><th>Max cost</th><th>Registered</th>
      </tr></thead><tbody>{tests.data.map((t) => <tr key={t.id}>
        <td><CloudLink href={page(t.id)}>{t.name}</CloudLink><small className="summary">{names[t.grader]} / {t.repetitions}×</small></td>
        <td>{label(t.version, data)}{t.baseline && <small className="summary">vs. {short(t.baseline)}</small>}</td>
        <td>{t.cases}</td><td>{t.trials}</td><td>{cost(t.maxCostMicros)}</td><td>{time(t.createdAt)}</td>
      </tr>)}</tbody></table></div> : <Quiet>No tests yet. Choose a published version with read-only agent tasks to grade its answers.
        {exampleBenchmark && " Run the sample to compare two support routers in this tab."}</Quiet>}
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
  return v ? eligibleOutputs(v.plan, grader).at(-1)?.id ?? "" : "";
}

export function NewAnswerTest({ data }: { data: Overview }) {
  const { go, guest } = useCloud();
  const { submit, busy, error, clear } = useAction();
  const options = data.versions.filter((v) => v.state === "published" && v.testable !== false)
    .map((v) => ({ value: v.id, label: label(v.id, data) }));
  const [version, setVersion] = useState(options[0]?.value ?? "");
  const [baseline, setBaseline] = useState("");
  const [task, setTask] = useState("");
  const [otherTask, setOtherTask] = useState("");
  const [name, setName] = useState("");
  const [grader, setGrader] = useState<BenchmarkSpec["grader"]>("label");
  const [tolerance, setTolerance] = useState("0");
  const [repetitions, setRepetitions] = useState(1);
  const [cases, setCases] = useState<BenchmarkSpec["cases"]>([{ input: "", expected: "" }]);
  const [importError, setImportError] = useState("");
  const candidate = useRecord("version", version);
  const control = useRecord("version", baseline);
  const output = task || defaultTask(candidate.data, grader);
  const baselineOutput = otherTask || defaultTask(control.data, grader);
  const routes = grader === "route" ? candidate.data?.plan.tasks.find((t) => t.id === output)?.routes : undefined;
  const count = cases.length * repetitions;
  const total = count * (baseline ? 2 : 1);
  const cap = count * ((candidate.data ? maximumCost(candidate.data.plan) : 0) + (control.data ? maximumCost(control.data.plan) : 0));
  const unavailable = candidate.data && !testable(candidate.data.plan) || control.data && !testable(control.data.plan);
  const incomplete = !name.trim() || !output || !!baseline && !baselineOutput || cases.some((c) => !c.expected.trim() || !c.input.trim());
  const checks = new Set(cases.map((c) => c.input.trim()));
  const problem = grader === "route" && candidate.data && (!routes || (baseline && control.data && !baselineOutput))
    ? "Choose a version with a decision on every path." :
    routes && cases.some((c) => c.expected.trim() && !routes.includes(c.expected.trim()))
      ? "Choose a declared route name for each case." : unavailable ? "Choose versions without external actions or workflow tasks." : total > TRIAL_LIMIT
    ? "Reduce repetitions or cases to stay within 120 projects." : !incomplete && checks.size < cases.length ? "Each input must be unique." : "";
  const update = (i: number, change: Partial<BenchmarkSpec["cases"][number]>) => {
    clear();
    setCases(cases.map((c, j) => i === j ? { ...c, ...change } : c));
  };
  const readFile = async (file: File) => {
    try {
      if (file.size > 220_000) throw new Error();
      const rows: unknown = JSON.parse(await file.text());
      if (!Array.isArray(rows) || !rows.length || rows.length > CASE_LIMIT || rows.some((r) =>
        typeof r?.input !== "string" || typeof r?.expected !== "string" || Object.keys(r).length !== 2)) throw new Error();
      setCases(rows);
      setImportError("");
    } catch { setImportError("Choose a JSON array with 1 to 64 pairs of input and expected strings, up to 220 KB."); }
  };
  async function register() {
    const spec = { name, version, output, grader, repetitions, cases,
      ...(baseline ? { baseline, baselineOutput } : {}), ...(grader === "number" ? { tolerance: Number(tolerance) } : {}) };
    const info = await submit("register", { spec });
    if (info) go(page(info.id));
  }
  if (!options.length || !canEdit(data.workspace.role)) return <Quiet>An editor needs to publish a read-only system first. <CloudLink className="ref" href="/systems">Systems</CloudLink></Quiet>;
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
              onValueChange={(v) => { setVersion(v); setTask(""); if (v === baseline) { setBaseline(""); setOtherTask(""); } }} /></InputGroup>
            <PickOutput grader={grader} label="Answer task" version={candidate.data} value={output} change={setTask} />
            <InputGroup label="Baseline"><Select size="sm" aria-label="Baseline" value={baseline} onValueChange={(v) => { setBaseline(v); setOtherTask(""); }}
              options={[{ value: "", label: "No comparison" }, ...options.filter((v) => v.value !== version)]} /></InputGroup>
            <PickOutput grader={grader} label="Baseline answer task" version={control.data} value={baselineOutput} change={setOtherTask} />
          </div>
          {routes && <small>Grade the selected route. Enter the exact label for each case. Available routes are {routes.join(", ")}.</small>}
          <Notice>{candidate.error?.message ?? control.error?.message}</Notice>
        </div>
        <Section title={"Cases / " + cases.length} actions={<Action disabled={cases.length === CASE_LIMIT}
          onClick={() => setCases([...cases, { input: "", expected: "" }])}>Add case</Action>}>
          {cases.map((item, i) => <div className="test-row" key={i}>
            <small>{i + 1}</small>
            <InputGroup label="Input"><Textarea density="compact" rows={2} aria-label={"Input " + (i + 1)} required maxLength={16384}
              value={item.input} onChange={(e) => update(i, { input: e.target.value })} /></InputGroup>
            <InputGroup label={routes ? "Expected route" : "Expected answer"}>{routes ?
              <Select size="sm" placeholder="Choose a route" aria-label={"Expected route " + (i + 1)} value={item.expected}
                options={routes.map((value) => ({ value, label: value }))} onValueChange={(value) => update(i, { expected: value })} />
              : <Textarea density="compact" rows={2} aria-label={"Expected answer " + (i + 1)} required maxLength={2048}
              value={item.expected} onChange={(e) => update(i, { expected: e.target.value })} />}</InputGroup>
            <Action aria-label={"Remove case " + (i + 1)} disabled={cases.length === 1} onClick={() => setCases(cases.filter((_, j) => i !== j))}>Remove</Action>
          </div>)}
          <details className="cloud-pad"><summary>Import cases</summary><div className="cloud-form pt-3">
            <InputGroup label="Replace the current cases with a JSON array" description={'[{"input":"Missing invoice","expected":"Billing"}]'}>
              <Input density="compact" type="file" accept="application/json,.json" onChange={(e) => {
                if (e.target.files?.[0]) void readFile(e.target.files[0]); e.target.value = "";
              }} />
            </InputGroup>
            <Notice>{importError}</Notice>
          </div></details>
        </Section>
      </div>
      <aside className="cloud-panel">
        <h2>Grading</h2>
        <InputGroup label="Match"><Select size="sm" aria-label="Match" value={grader} onValueChange={(v) => { setGrader(v as BenchmarkSpec["grader"]); setTask(""); setOtherTask(""); clear(); }}
          options={graders.map((g) => ({ value: g, label: names[g] }))} /></InputGroup>
        {grader === "number" && <InputGroup label="Absolute tolerance"><Input density="compact" type="number" min={0} step="any" value={tolerance} required onChange={(e) => setTolerance(e.target.value)} /></InputGroup>}
        <InputGroup label="Repetitions per case"><Select size="sm" aria-label="Repetitions per case" value={String(repetitions)}
          onValueChange={(v) => setRepetitions(Number(v))} options={[1, 2, 3, 4, 5].map((v) => ({ value: String(v), label: String(v) }))} /></InputGroup>
        <Facts values={[[ "Projects", total ], [ "Max cost", cost(cap) ]]} />
        <p className="quiet">{guest ? "This sample runs in the current tab. Use fictional data." : "Workers see case inputs. Reference answers stay on the server. Use synthetic or approved examples."}</p>
        <p className="quiet">Only published versions with read-only agents and optional human approvals can run. The cost ceiling includes retries.</p>
        <Notice>{problem || error}</Notice>
      </aside>
    </div>
  </form>;
}
