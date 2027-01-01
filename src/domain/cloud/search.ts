import type { RunStatus } from "@/domain/runs/types";

type Source = {
  workflows: { id: string; name: string; description?: string }[];
  projects: { id: string; name: string; state: string }[];
  versions: { id: string; name: string; state: string }[];
  benchmarks: { id: string; name: string }[];
  runs: { id: string; systemName: string; status: RunStatus; startedAt: string }[];
};

export function searchWorkspace(data: Source, query: string) {
  const needle = query.trim().toLowerCase().slice(0, 160);
  const matches = (...fields: (string | undefined)[]) =>
    !needle || fields.some((s) => s?.toLowerCase().includes(needle));
  function results(items: Source["projects"]) {
    return items.filter((item) => matches(item.id, item.name, item.state))
      .slice(0, 6).map(({ id, name, state }) => ({ id, name, state }));
  }
  return {
    projects: results(data.projects),
    systems: results(data.versions),
    benchmarks: data.benchmarks.filter((item) => matches(item.id, item.name)).slice(0, 4).map(({ id, name }) => ({ id, name })),
    workflows: data.workflows.filter((w) => matches(w.id, w.name, w.description)).slice(0, 8).map(({ id, name }) => ({ id, name })),
    runs: data.runs.filter((r) => matches(r.id, r.systemName, r.status.replaceAll("_", " "))).slice(0, 6)
      .map(({ id, systemName, status, startedAt }) => ({ id, workflowName: systemName, status, startedAt }))
  };
}
