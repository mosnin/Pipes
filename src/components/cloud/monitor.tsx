"use client";

import { Select } from "@/components/ui/select";
import { Input, Textarea } from "@/components/ui/input";
import { useState } from "react";
import useSWR from "swr";
import { useShell } from "@/components/shell/preferences";
import { callApi } from "@/components/runs/run-format";
import type { UsageSummary } from "@/domain/usage/service";
import type { Overview } from "@/domain/cloud/overview";
import type { createObservabilityService } from "@/domain/services/observability";
import { useCloud, useRecord } from "./data";
import { DispatchDrill } from "./dispatch-drill";
import { ServiceHealth } from "./service-health";
import { ProjectTable } from "./projects";
import { Action, canEdit, CloudLink, CloudTitle, cost, duration, Facts, InputGroup, Jump, Loading, Measures, Modes, Notice, percent, Quiet, Refresh, Section, short, State, time } from "./ui";

type Health = {
  auth: string; storage: string; graph: boolean; appEvents: boolean;
  delivery: { configured: boolean; linked: boolean; pending: number; dead: number; sent: number; lastSentAt: number };
  retention: { days: number }; usage: UsageSummary;
};
type Trace = Awaited<ReturnType<ReturnType<typeof createObservabilityService>["graph"]>>;
const count = (n: number) => n > 100 ? "100+" : n;
const decimal = (n: number) => +n.toFixed(2);

function Instrumentation() {
  const { settings } = useShell();
  const { data, error, mutate } = useSWR<Health>("/api/cloud/health", { refreshInterval: settings.refresh === "manual" ? 0 : 60_000, shouldRetryOnError: false });
  if (!data) return <Loading error={error} retry={mutate} />;
  const { delivery, usage } = data;
  const configured = delivery.configured && delivery.linked && data.appEvents;
  const status = !configured ? "Unconfigured" : delivery.dead ? "Needs attention" : delivery.pending ? "Sending" : delivery.sent ? "Delivered" : "No recent delivery";
  return <>
    <Section title="Admetos event delivery" actions={<Refresh run={mutate} />}>
      <Measures values={[[ "Delivery", status ], [ "Pending", count(delivery.pending) ], [ "Dead letters", count(delivery.dead) ], [ "Sent records", count(delivery.sent) ]]} />
      <Quiet>{configured ? delivery.lastSentAt ? "Most recent delivery among the latest records was " + time(delivery.lastSentAt) + "." : "No retained delivery receipts." :
        "Delivery requires Admetos Events credentials on the application and the data service, and a linked Admetos organization."}
        {" "}Delivery counts are capped at 100 per state. Sent receipts are retained for seven days.</Quiet>
    </Section>
    <div className="cloud-split">
      <div>
        <Section title={"Usage / " + usage.month}>
          <Measures values={[[ "Runs started", usage.totals.runs ], [ "Completed steps", usage.totals.steps ], [ "API and MCP calls", usage.totals.calls ]]} />
          <div className="cloud-table"><table><thead><tr><th>Day</th><th>Runs</th><th>Steps</th><th>Calls</th></tr></thead>
            <tbody>{[...usage.daily].reverse().filter((d) => d.runs || d.steps || d.calls).map((d) => <tr key={d.day}><td>{d.day}</td><td>{d.runs}</td><td>{d.steps}</td><td>{d.calls}</td></tr>)}</tbody>
          </table></div>
          {!usage.daily.some((d) => d.runs || d.steps || d.calls) && <Quiet>No activity this month.</Quiet>}
        </Section>
      </div>
      <div className="cloud-panel">
        <h2>Configuration</h2>
        <Facts values={[[ "Sign-in", data.auth ], [ "Data service", data.storage ], [ "Organization", delivery.linked ? "Linked" : "Local" ],
          [ "Events / app", data.appEvents ? "Configured" : "Off" ], [ "Events / data service", delivery.configured ? "Configured" : "Off" ],
          [ "Neo4j", data.graph ? "Configured" : "Off" ], [ "Raw traces", data.retention.days + " days" ], [ "Decision costs", cost(usage.decisions.costMicros) ]]} />
        <Jump href="/settings/trust">Trust and retention</Jump>
        <Jump href="/settings/audit">Audit log</Jump>
        <Jump href="/settings/rails">Execution rails</Jump>
      </div>
    </div>
  </>;
}

function Traces({ data, workflow }: { data: Overview; workflow: string }) {
  const [id, setId] = useState(workflow);
  const [trace, setTrace] = useState("");
  const [source, setSource] = useState("journal");
  const [run, setRun] = useState("");
  const [raw, setRaw] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [range, setRange] = useState({ from: "", to: "" });
  const params = new URLSearchParams({ systemId: id });
  if (trace) params.set("traceId", trace);
  if (range.from) params.set("from", new Date(range.from).toISOString());
  if (range.to) params.set("to", new Date(range.to).toISOString());
  const query = useSWR<Trace>(id ? "/api/observations?" + params.toString() : null, { shouldRetryOnError: false });
  const logs = data.runs.filter((r) => r.systemId === id && !!r.endedAt);
  const selectedRun = run || logs[0]?.id;
  const send = async () => {
    setBusy(true); setInfo(""); setError("");
    try {
      const body = source === "mapping" ? { systemId: id, names: JSON.parse(raw) }
        : { systemId: id, source, payload: source === "journal" ? { runId: selectedRun } : JSON.parse(raw) };
      const response = await callApi<{ added?: unknown[] | number; expired?: number }>("/api/observations", { method: source === "mapping" ? "PUT" : "POST", body });
      if (!response.ok) throw new Error(response.message);
      const added = response.data.added;
      setInfo(source === "mapping" ? "Saved the name mapping for new observations." :
        "Added " + (Array.isArray(added) ? added.length : added ?? 0) + " records. " + (response.data.expired ?? 0) + " outside retention.");
      if (source === "journal" && selectedRun) setTrace(selectedRun);
      setRaw("");
      await query.mutate();
    } catch (e) { setError(e instanceof SyntaxError ? "Paste a valid JSON payload." : e instanceof Error ? e.message : "Could not save observations."); }
    finally { setBusy(false); }
  };
  const reading = query.data;
  if (!id) return <Quiet>Save a workflow to begin collecting traces.</Quiet>;
  return <>
    <div className="cloud-pad cloud-actions">
      <InputGroup label="Workflow"><Select size="sm" aria-label="Workflow" value={id} onValueChange={(choice) => {
        setId(choice); setTrace(""); setRun(""); setRaw(""); setError(""); setInfo("");
      }} placeholder="Choose a workflow"
        options={data.workflows.map((w) => ({ value: w.id, label: w.name }))} /></InputGroup>
      <InputGroup label="From (UTC)"><Input density="compact" type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></InputGroup>
      <InputGroup label="Until (UTC)"><Input density="compact" type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></InputGroup>
      <InputGroup label="Trace ID"><Input density="compact" type="search" defaultValue={trace} key={trace} placeholder="All traces" onBlur={(e) => setTrace(e.target.value.trim())}
        onKeyDown={(e) => { if (e.key === "Enter") setTrace(e.currentTarget.value.trim()); }} /></InputGroup>
    </div>
    <div className="cloud-split"><div>
      {!reading ? <Loading error={query.error} retry={query.mutate} /> : <>
        {reading.collection.more && <Quiet>Some traces are still queued. Refresh to collect the next batch. If the queue persists, check retention and storage limits.</Quiet>}
        <Measures values={[[ "Traces", reading.observed.traces ], [ "Observations", reading.observed.observations ],
          [ "Unobserved steps", reading.comparison.designedOnly.nodes.length ], [ "Unexpected edges", reading.comparison.observedOnly.edges.length ]]} />
        <Section title="Observed nodes" actions={<Refresh run={query.mutate} />}>
          {reading.observed.nodes.length ? <div className="cloud-table">
            <table><thead><tr><th>Node</th><th>Visits</th><th>Errors</th><th>Mean time</th><th>Queue estimate</th><th>Cost</th></tr></thead>
            <tbody>{reading.observed.nodes.map((n) => {
              const op = reading.operations?.nodes.find((item) => item.key === n.key);
              return <tr key={n.key}><td>{n.key}</td><td>{n.count}</td><td>{n.errors}</td><td>{duration(n.durationMs / n.count)}</td>
                <td>{op?.kingman != null ? duration(op.kingman) : "Insufficient data"}</td><td>{cost(n.costMicroUsd)}</td></tr>;
            })}</tbody></table></div> : <Quiet>No trace evidence in this window. Import a run journal or a trace export.</Quiet>}
          {reading.observed.bottleneck && <Quiet>Highest service demand / {reading.observed.bottleneck}</Quiet>}
        </Section>
        {reading.trace && <Section title="Trace timeline">
          {reading.trace.expanded.nodes.map((n) => <div key={n.id} className="cloud-bar"><code>{n.key}</code><State value={n.level} /><span>{duration(n.durationMs)}</span></div>)}
          {!reading.trace.expanded.nodes.length && <Quiet>No retained spans for this trace ID.</Quiet>}
        </Section>}
        <Section title="Design drift">
          <div className="cloud-pad"><Facts values={[[ "Only in design", reading.comparison.designedOnly.nodes.join(", ") || "None" ],
            [ "Only in traces", reading.comparison.observedOnly.nodes.join(", ") || "None" ],
            [ "Shared connections", reading.comparison.both.edges.length ]]} /></div>
        </Section>
      </>}
    </div>
    <div className="cloud-panel">
      <Jump href={"/systems/" + id + "/observed"}>Open observed map</Jump>
      {canEdit(data.workspace.role) && <>
        <h2>Import evidence</h2>
        <InputGroup label="Source"><Select size="sm" aria-label="Source" value={source} onValueChange={(choice) => { setSource(choice); setError(""); setInfo(""); setRaw(""); }}
        options={[
          { value: "journal", label: "Completed run journal" },
          { value: "otlp", label: "OpenTelemetry JSON" },
          { value: "langfuse", label: "Langfuse export" },
          { value: "bus", label: "CloudEvents lineage" },
          { value: "pipes", label: "Fabric1 observations" },
          { value: "mapping", label: "Bind names to node IDs" }
        ]} /></InputGroup>
        {source === "journal" ? <InputGroup label="Run">
          <Select size="sm" aria-label="Run" value={selectedRun ?? ""} onValueChange={(choice) => setRun(choice)} disabled={!logs.length} placeholder="No finished runs"
        options={logs.map((r) => ({ value: r.id, label: short(r.id) + " / " + r.status + " / " + time(r.startedAt) }))} /></InputGroup>
          : <InputGroup label="JSON" description="Remove secrets and personal data before importing. Limit 1 MiB.">
            <Textarea density="compact" rows={10} spellCheck={false} value={raw} onChange={(e) => setRaw(e.target.value)} />
          </InputGroup>}
        <Action primary disabled={busy || (source === "journal" ? !selectedRun : !raw.trim())} onClick={send}>{source === "mapping" ? "Save mapping" : "Import"}</Action>
        <Notice>{error}</Notice><Notice role="status">{info}</Notice>
      </>}
    </div></div>
  </>;
}

export function Monitor() {
  const { data, error, mutate } = useRecord("overview");
  const { params, guest, go } = useCloud();
  const requested = params.get("workflow");
  const target = params.get("tab");
  const tab = guest ? target==="service"?"service":"activity" : requested || target === "traces" ? "traces"
    : target === "delivery" || target === "service" ? target : "activity";
  if (!data) return <Loading error={error} retry={mutate} />;
  const done = data.runs.filter((r) => r.endedAt);
  const times = done.flatMap((r) => r.durationMs == null ? [] : [r.durationMs]).sort((a, b) => a - b);
  const p95 = times[Math.ceil(times.length * 0.95) - 1];
  const active = data.projects.filter((p) => p.state === "running");
  const reserved = active.reduce((sum, p) => sum + p.reserved, 0);
  const terminal = data.projects.filter((p) => ["completed", "failed", "canceled"].includes(p.state));
  const tasks = active.reduce((sum, p) => sum + p.active, 0);
  return <>
    <CloudTitle title="Monitoring" subline={guest ? "Simulated work from this tab. No external calls or charges." : "Latest " + data.window + " records per category. Usage and latency reflect recorded work."}>
      {guest ? <Jump href="/projects?review=1">Needs review</Jump> : <><Jump href="/approvals">Approvals</Jump><Jump href="/runs">All runs</Jump></>}
      <Refresh run={mutate} />
    </CloudTitle>
    {guest ? <div className="cloud-bar"><Modes label="Monitoring view" value={tab} onSelect={view=>go(view==="activity"?"/monitor":"/monitor?tab=service")}
      choices={[[ "activity", "Execution" ], [ "service", "Dispatch rehearsal" ]]} /></div> : <div className="cloud-bar gd-nav"><Modes label="Monitoring view" value={tab} onSelect={(view) => go(view === "activity" ? "/monitor" : "/monitor?tab=" + view)}
      choices={[[ "activity", "Execution" ], [ "traces", "Traces" ], [ "service", "Service" ], [ "delivery", "Admetos and usage" ]]} /></div>}
    {tab === "service" && guest ? <DispatchDrill/> : tab === "service" ? <ServiceHealth key={params.get("window")} role={data.workspace.role} target={params.get("window")} /> :
      tab === "delivery" ? <Instrumentation /> : tab === "traces" ? <Traces data={data} workflow={requested || data.workflows[0]?.id || ""} /> : <>
      <Measures values={[[ "Running projects", active.length ], [ "Active tasks", tasks, cost(reserved) + " reserved" ],
        [ "Project completion", terminal.length ? percent(terminal.filter((p) => p.state === "completed").length / terminal.length) : "No data", terminal.length + " ended" ],
        [ "Run P95", duration(p95), times.length + " timed runs" ], [ "Failed runs", done.filter((r) => r.status === "failed").length ]]} />
      <Section title="Projects" actions={<CloudLink className="ref" href="/projects">All projects</CloudLink>}>
        {data.projects.length ? <ProjectTable entries={data.projects.slice(0, 8)} /> : <Quiet>No project activity yet.</Quiet>}
      </Section>
      <Section title="Workflow runs">
        {data.runs.length ? <div className="cloud-table"><table>
          <thead><tr><th>Workflow</th><th>Status</th><th>Steps</th><th>Duration</th><th>Cost</th><th>Last event</th></tr></thead>
          <tbody>{data.runs.map((r) => <tr key={r.id}>
            <td><CloudLink href={"/runs/" + r.id}>{r.systemName}</CloudLink><small className="summary">{short(r.id)}</small></td>
            <td><State value={r.status} /></td><td>{decimal(r.stepCount)}</td>
            <td>{r.durationMs == null ? "In progress" : duration(r.durationMs)}</td><td>{cost(r.costMicros)}</td><td>{time(r.updatedAt)}</td>
          </tr>)}</tbody>
        </table></div> : <Quiet>No workflow runs recorded yet.</Quiet>}
      </Section>
    </>}
  </>;
}
