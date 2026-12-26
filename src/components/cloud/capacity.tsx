"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { capacitySearch, MAX_PROJECTS, MAX_SLOTS, stations, type CapacityReport, type CapacitySpec } from "@/domain/cloud/capacity";
import type { Overview } from "@/domain/cloud/overview";
import type { Version } from "@/domain/cloud/records";
import { CapacityChart } from "./capacity-chart";
import { useCloud, useRecord } from "./data";
import { Action, CloudLink, cost, duration, Facts, InputGroup, Jump, Loading, Measures, Notice, Quiet, Section, short, State } from "./ui";

const kinds = { agent: "Agent", approval: "Person", workflow: "Workflow", external: "External action" };
const defaultSpec = (v: Version): CapacitySpec => ({
  projects: 24, intervalMs: 10000, maxSlots: Math.max(32, stations(v.plan).length),
  targetMs: Math.min(180000, v.plan.policy.deadlineMs), onTimePercent: 100, objective: "cost"
});

function Results({ report: r }: { report: CapacityReport }) {
  const choice = r.selected ?? r.closest;
  const rows = [
    ["Planned arrivals", choice],
    ["All at once", r.checks?.burst],
    ["Stress / path " + r.checks?.path, r.checks?.stress]
  ] as const;
  return <>
    <Section title={r.selected ? "Selected allocation" : "No qualifying allocation"} actions={
      <State value={r.state === "review" ? "passed" : "hold"} label={r.state === "review" ? "Ready for review" : r.state === "sensitive" ? "Sensitive to load" : "Below target"} />
    }>
      {choice ? <Measures values={[
        [r.selected ? "Reserved slots" : "Closest plan", choice.size, cost(choice.price) + " fixed"],
        ["On time", choice.met + " / " + choice.total, r.required + " required"],
        ["P95 duration", duration(choice.p95Ms), duration(r.targetMs) + " target"],
        ["Task charges", cost(choice.costMicros), choice.attempts + " attempts"]
      ]} /> : <div className="cloud-pad"><Facts values={[
        ["Minimum slots", r.minimum], ["Minimum reservation", cost(r.minimumPrice)], ["Slot limit", r.inputs.maxSlots]
      ]} /></div>}
      <Quiet>{r.reason} {r.qualified} of {r.tested} tested allocations qualify.
        {r.overCap > 0 && " Skipped " + r.overCap + " over the limits."}
        {r.possible > r.tested + r.overCap && " The search sampled " + (r.tested + r.overCap) + " of " + r.possible + " staffing levels."}</Quiet>
    </Section>
    {choice && <Section title="Load checks">
      <div className="cloud-table capacity-results"><table aria-label="Load checks">
        <thead><tr><th>Arrivals</th><th>On time</th><th>P95</th><th>Last finish</th><th>Task charges</th></tr></thead>
        <tbody>{rows.map(([name, result]) => result && <tr key={name}>
          <td>{name}<small className="summary">{result.meets ? "Meets target" : result.overBudget ? "Over budget" : "Late"}</small></td>
          <td>{result.met} / {result.total}</td><td>{duration(result.p95Ms)}</td><td>{duration(result.windowMs)}</td><td>{cost(result.costMicros)}</td>
        </tr>)}</tbody>
      </table></div>
      {!r.selected && <Quiet>Stress checks need a qualifying plan. These estimates describe the closest tested allocation.</Quiet>}
    </Section>}
    <CapacityChart report={r} />
    <Section title={r.selected ? "Staffing by role" : choice ? "Closest staffing plan" : "Required roles"}>
      <div className="cloud-table capacity-results"><table aria-label="Staffing by role">
        <thead><tr><th>Role</th><th>Slots</th><th>Mean wait</th><th>Peak active</th><th>Reservation</th></tr></thead>
        <tbody>{r.roles.map((p) => <tr key={p.kind + "/" + p.role}>
          <td>{p.role}<small className="summary">{kinds[p.kind]}</small></td>
          <td>{p.size}</td><td>{p.count ? duration(p.waitMs / p.count) : "No work"}</td>
          <td>{p.peak}</td><td>{cost(p.size * p.priceMicros)}</td>
        </tr>)}</tbody>
      </table></div>
      <Quiet>Wait starts when dependencies finish. It includes delays from both staffing and each project’s parallelism limit.</Quiet>
    </Section>
    <details className="cloud-pad"><summary>Assumptions and limits</summary>
      <div className="cloud-form pt-3">
        <p>The plan cycles through {r.represented} of {r.paths} reachable paths. Tasks use their configured duration and cost limit.
          Votes use every allowed call. Local rules need no worker.</p>
        <p>Each role starts at its minimum. The next slot goes to the available role with the most service time per slot.
          The search compares these allocations only. Reservation prices cover this batch. Task charges are separate.</p>
        <p>The selected allocation faces simultaneous arrivals, then the path with the most work using all retries and 50% longer service.
          The forecast lets late work finish and flags budget violations. A live project enforces its limits.</p>
        <p>No resources are provisioned. Check a representative workload, provider limits, approvals and actual costs before rollout.</p>
      </div>
    </details>
  </>;
}

function Numeric({ name, label, initial, max, min = 1, step = 1 }: {
  name: string; label: string; initial: number; max: number; min?: number; step?: number;
}) {
  return <InputGroup label={label}><Input density="compact" required type="number" name={name}
    defaultValue={initial} min={min} max={max} step={step} /></InputGroup>;
}

function Allocation({ version }: { version: Version }) {
  const [inputs, run] = useState(() => defaultSpec(version));
  const [answer, save] = useState<{ inputs: CapacitySpec; report?: CapacityReport; error?: string }>();
  const [dirty, mark] = useState(false);
  const [objective, select] = useState<"cost" | "wait">("cost");
  const [reset, clear] = useState(0);
  const busy = inputs !== answer?.inputs;
  const pools = stations(version.plan);
  const defaults = defaultSpec(version);
  const study = answer?.report;

  // Let the UI render and handle cancellation between schedules. The same
  // generator powers MCP and the local example with no private network reads.
  useEffect(() => {
    const engine = capacitySearch(version.plan, inputs);
    function advance() {
      const started = performance.now();
      try {
        do {
          const result = engine.next();
          if (result.done) { save({ inputs, report: result.value }); return; }
        } while (performance.now() - started < 12);
        timer = window.setTimeout(advance, 0);
      } catch (e) { save({ inputs, error: (e as Error).message }); }
    }
    let timer = window.setTimeout(advance, 0);
    return () => window.clearTimeout(timer);
  }, [inputs, version.plan]);

  function read(form: HTMLFormElement) {
    const data = new FormData(form);
    const number = (name: string) => Number(data.get(name));
    const micros = (name: string) => Math.round(number(name) * 1e6);
    const limits = pools.flatMap((p, i) => {
      const min = number("min" + i), max = number("max" + i), priceMicros = micros("price" + i);
      return min === 1 && max === MAX_SLOTS && !priceMicros ? [] : [{ ...p, min, max, priceMicros }];
    });
    run({ projects: number("count"), intervalMs: Math.round(number("interval") * 1000), maxSlots: number("slots"),
      onTimePercent: number("target"), targetMs: Math.round(number("seconds") * 1000), objective,
      ...(data.get("budget") ? { slotBudgetMicros: micros("budget") } : {}), ...(limits.length ? { pools: limits } : {}) });
    mark(false);
  }

  return <div className="cloud-split capacity-layout">
    <div aria-busy={busy}>
      {busy && <Quiet>Comparing staffing levels…</Quiet>}
      {dirty && <Quiet>Inputs changed. Run the study again to update these estimates.</Quiet>}
      {!busy && answer?.error && <Notice>{answer.error}</Notice>}
      {study && <Results key={JSON.stringify(study.inputs)} report={study} />}
    </div>
    <form key={reset} className="cloud-panel" onChange={() => mark(true)}
      onSubmit={(event) => { event.preventDefault(); read(event.currentTarget); }}>
      <div className="capacity-heading"><h2>Workload</h2>
        <Action onClick={() => { select("cost"); clear(reset + 1); mark(false); run(defaults); }}>Reset</Action>
      </div>
      <div className="cloud-duo">
        <Numeric name="count" label="Projects" max={MAX_PROJECTS} initial={defaults.projects} />
        <Numeric name="interval" label="Interval (s)" max={86400} min={0} step={.001} initial={10} />
        <Numeric name="seconds" label="Time target (s)" max={version.plan.policy.deadlineMs / 1000} min={.001} step={.001} initial={defaults.targetMs! / 1000} />
        <Numeric name="target" label="On time (%)" max={100} initial={100} />
      </div>
      <p className="quiet">Set the interval to zero for simultaneous arrivals. Each project allows {version.plan.policy.parallelism} parallel tasks, {duration(version.plan.policy.deadlineMs)} and {cost(version.plan.policy.budgetMicros)}.</p>
      <div className="cloud-duo">
        <Numeric name="slots" label="Slot limit" initial={defaults.maxSlots} max={MAX_SLOTS} />
        <InputGroup label="Slot budget ($)"><Input name="budget" density="compact" type="number" min={0} max={1000000} step={.000001} placeholder="No cap" /></InputGroup>
      </div>
      <InputGroup label="Optimize for">
        <Select size="sm" aria-label="Optimize for" value={objective}
          options={[{ value: "cost", label: "Lowest reservation cost" }, { value: "wait", label: "Least queue time" }]}
          onValueChange={(v) => { select(v as typeof objective); mark(true); }} />
      </InputGroup>

      <details className="capacity-limits">
        <summary>Role limits and rates</summary>
        <p className="quiet">Each rate is in USD per reserved slot for this batch. Leave zero to compare slot counts. Use separate rates only if the task charge excludes them.</p>
        {pools.map((p, i) => <fieldset key={i}>
          <legend>{p.role} <small>{kinds[p.kind]}</small></legend>
          <Numeric name={"min" + i} label="Min" initial={1} max={MAX_SLOTS} />
          <Numeric name={"max" + i} label="Max" initial={MAX_SLOTS} max={MAX_SLOTS} />
          <Numeric name={"price" + i} label="Rate ($)" initial={0} max={1000000} min={0} step={.000001} />
        </fieldset>)}
      </details>
      <Notice>{dirty && "Run the study to apply the new inputs."}</Notice>
      <Action type="submit" primary disabled={busy}>{busy ? "Calculating…" : "Run capacity study"}</Action>
      {study && !busy && !dirty && <a className="cloud-action" download={"fabric1-capacity-" + short(version.id) + ".json"}
        href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify({ version: version.id, ...study }, null, 2))}>Export estimate</a>}
      <p className="quiet">This is a forecast. No projects start and no slots are reserved.</p>
    </form>
  </div>;
}

export function CapacityView({ data }: { data: Overview }) {
  const { params } = useCloud();
  const choices = data.versions.filter((v) => v.state !== "retired");
  const [selected, choose] = useState(params.get("version") ?? "");
  const id = selected || choices[0]?.id;
  const { data: version, error, mutate } = useRecord("version", id);
  if (!id) return <Quiet>Choose a saved system to estimate its staffing needs. <CloudLink className="ref" href="/systems">Systems</CloudLink></Quiet>;
  const options = choices.map((v) => ({ value: v.id, label: v.name + " / " + short(v.id) }));
  if (version && !options.some((o) => o.value === id)) options.unshift({ value: id, label: version.plan.name + " / " + short(id) });
  return <>
    <div className="cloud-bar">
      <Select size="sm" aria-label="System version" value={id} options={options} onValueChange={choose} />
      <Jump href={"/systems?version=" + id}>Open system</Jump>
    </div>
    {version ? <Allocation key={version.id} version={version} /> : <Loading error={error} retry={mutate} />}
  </>;
}
