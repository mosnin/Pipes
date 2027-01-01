"use client";

import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { useState } from "react";
import useSWR from "swr";
import type { AgentSession } from "@/domain/agent_builder/model";
import type { GraphActionProposal } from "@/domain/agent_builder/actions";
import type { BuilderStrategy, PatternArtifact } from "@/domain/agent_builder/memory";
import type { EvaluationRecord, LearningArtifact, SkillPerformanceRecord, StrategyPerformanceRecord } from "@/domain/agent_builder/evaluation";
import type { ExperimentRecord, SkillVersionBinding } from "@/domain/agent_builder/operations";
import type { AgentPolicy } from "@/domain/agent_builder/policy";
import type { Overview } from "@/domain/cloud/overview";
import { CloudLink, duration, Facts, Filter, Jump, Loading, percent, Quiet, Refresh, short, State, time } from "./ui";

export const assistant = (workflow: string, session = "open") =>
  "/systems/" + encodeURIComponent(workflow) + "?assistant=" + encodeURIComponent(session);

type Entry = { title: string; body: string; status: string; details?: string; session?: string; workflow?: string; at: string };
type RecordBase = { id: string; workspaceId: string };
function source<T extends RecordBase>(title: string, describe: (row: T) => Entry) {
  return { title, row: (item: RecordBase) => describe(item as T) };
}

// Project only the selected view. Never echo a raw proposal payload, model prompt or tool result.
const sources = {
  sessions: source<AgentSession>("Sessions", (s) => ({
    title: s.title, body: "Created " + time(s.createdAt), status: "session", at: s.updatedAt, workflow: s.systemId, session: s.id
  })),
  proposals: source<GraphActionProposal>("Proposals", (p) => ({
    title: p.actionType, body: p.rationale, status: p.status, at: p.proposedAt, workflow: p.targetSystemId, session: p.sessionId,
    details: [p.riskClass, p.validationStatus, p.applyMode, p.reviewDecision?.decision].filter(Boolean).join(" / ")
  })),
  evaluations: source<EvaluationRecord>("Builder evaluations", (e) => ({
    title: e.type, body: e.rationale, status: e.outcome, at: e.createdAt, workflow: e.systemId,
    details: [e.scope, percent(e.score.value), ...e.signals.map((s) => s.key + " " + s.value + " · " + s.explanation)].join(" / ")
  })),
  "learning-artifacts": source<LearningArtifact>("Lessons", (l) => ({
    title: l.title, body: l.summary, status: l.confidence + " confidence", at: l.createdAt, workflow: l.systemId, details: l.sourceEvaluationIds.length + " evaluations"
  })),
  patterns: source<PatternArtifact>("Patterns", (p) => ({
    title: p.title, body: p.summary, status: p.status, at: p.updatedAt, workflow: p.systemId,
    details: [p.intendedUse, p.riskNotes, ...p.tags].filter(Boolean).join(" / ")
  })),
  strategies: source<BuilderStrategy>("Strategies", (s) => ({
    title: s.name, body: s.summary, status: s.status, at: s.updatedAt, workflow: s.systemId, details: s.reviewPosture
  })),
  "strategy-performance": source<StrategyPerformanceRecord>("Strategy results", (r) => ({
    title: r.strategyName, body: r.notes, status: percent(r.overallScore), at: r.createdAt, workflow: r.systemId,
    details: percent(r.acceptanceRate) + " accepted / " + percent(r.validationScore) + " validation"
  })),
  skills: source<SkillVersionBinding>("Skill versions", (s) => ({
    title: s.skillId + " v" + s.version, body: s.notes, status: s.status, at: s.createdAt
  })),
  "skill-performance": source<SkillPerformanceRecord>("Skill results", (r) => ({
    title: r.skillId, body: r.notes, status: percent(r.overallScore), at: r.createdAt, workflow: r.systemId,
    details: r.role + " / " + percent(r.successRate) + " success / " + percent(r.acceptedBatchRate) + " batches accepted"
  })),
  experiments: source<ExperimentRecord>("Experiments", (e) => ({
    title: e.name, body: e.objective, status: e.status, at: e.createdAt, details: e.variantIds.length + " variants"
  }))
};

export function BuilderRecords({ overview }: { overview: Overview }) {
  const [topic, setTopic] = useState<keyof typeof sources>("sessions");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(40);
  const query = useSWR<RecordBase[]>("/api/agent/" + topic, { shouldRetryOnError: false });
  const names = new Map(overview.workflows.map((w) => [w.id, w.name]));
  const view = sources[topic];
  const rows = (query.data ?? []).filter((s) => s.workspaceId === overview.workspace.id)
    .map((s) => ({ id: s.id, ...view.row(s) }))
    .filter((r) => [r.title, r.body, r.status, names.get(r.workflow ?? "")].join(" ").toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a, b) => b.at.localeCompare(a.at));
  return <>
    <div className="cloud-bar">
      <Select size="sm" aria-label="Builder records" value={topic} onValueChange={(choice) => { setFilter(""); setLimit(40); setTopic(choice as keyof typeof sources); }}
        options={Object.entries(sources).map(([value, item]) => ({ value, label: item.title }))} />
      <div className="cloud-actions"><Filter value={filter} label="Filter records" change={setFilter} /><Refresh run={query.mutate} /></div>
    </div>
    {!query.data ? <Loading error={query.error} retry={query.mutate} /> : !rows.length
      ? <Quiet>{filter ? "No matching records." : "No " + view.title.toLowerCase() + " recorded in this workspace."}</Quiet>
      : <div className="cloud-table">
        <table><thead><tr><th>{view.title}</th><th>Status or score</th><th>Workflow</th><th>Updated</th></tr></thead>
          <tbody>{rows.slice(0, limit).map((row) => <tr key={row.id}>
            <td><p className="font-medium">{row.title.replaceAll("_", " ")}</p>
              <p className="max-w-[70ch] whitespace-normal">{row.body}</p>
              {row.details && <small className="block max-w-[70ch] whitespace-normal">{row.details}</small>}
            </td>
            <td><State value={row.status} /></td>
            <td>{row.workflow ? names.has(row.workflow)
              ? <CloudLink href={assistant(row.workflow, row.session)}>{names.get(row.workflow)}</CloudLink>
              : short(row.workflow) : "Workspace"}</td>
            <td>{time(row.at)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    {rows.length > limit && <div className="cloud-bar"><SurfaceButton surface="link" onClick={() => setLimit(limit + 40)}>Show more records</SurfaceButton></div>}
  </>;
}

export function BuilderPolicy() {
  const { data: policy, error, mutate } = useSWR<AgentPolicy>("/api/agent/policy", { shouldRetryOnError: false });
  if (!policy) return <Loading error={error} retry={mutate} />;
  return <>
    <h2>Builder policy</h2>
    <Facts values={[
      ["Posture", policy.risk.posture], ["Approvals", policy.approval.strictness],
      ["Safe auto-apply", policy.risk.safeAutoApplyEnabled ? "On" : "Off"],
      ["Parallel runs", policy.concurrency.maxConcurrentRunsPerWorkspace],
      ["Time per run", duration(policy.runtime.maxRunDurationMs)],
      ["Calls per run", policy.runtime.maxProviderCallsPerRun],
      ["Token budget", policy.cost.maxRunTokenBudget.toLocaleString("en-US")],
      ["Spend limit", "$" + policy.cost.maxRunCostUsd + " / run"]
    ]} />
    <Jump href="/settings/operations">Assistant settings</Jump>
    <Jump href="/settings/rails">Execution rails</Jump>
  </>;
}
