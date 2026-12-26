"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { SearchInput } from "@/components/ui/input";
import type { GraphNode, GraphPipe } from "@/components/editor/editor_state";
import { cn } from "@/lib/utils";

export type WorkflowView = "graph" | "table";

export function WorkflowViewTabs({ value, onChange }: { value: WorkflowView; onChange: (value: WorkflowView) => void }) {
  return (
    <Tabs
      label="Workflow view"
      className="border-0"
      value={value}
      onValueChange={(next) => onChange(next as WorkflowView)}
      items={[
        { value: "graph", label: "Graph" },
        { value: "table", label: "Table" }
      ]}
    />
  );
}

export function stepTypeLabel(type: string) {
  return type.replace(/([a-z])([A-Z])/g, (_, first, second) => `${first} ${second.toLowerCase()}`);
}

const STEP_SWATCHES: Record<string, string> = {
  Input: "bg-(--workflow-input)",
  Trigger: "bg-(--workflow-input)",
  Agent: "bg-(--workflow-agent)",
  Guardrail: "bg-(--workflow-check)",
  HumanApproval: "bg-(--workflow-review)",
  Output: "bg-(--workflow-output)",
  Decision: "bg-(--workflow-review)",
  Condition: "bg-(--workflow-review)"
};

export function StepType({ type }: { type: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-muted-foreground">
      <span aria-hidden="true" className={cn("size-2 shrink-0", STEP_SWATCHES[type] ?? "bg-muted-foreground")} />
      <span className="truncate">{stepTypeLabel(type)}</span>
    </span>
  );
}

export function WorkflowSteps({ nodes, pipes, selectedId, onSelect }: {
  nodes: GraphNode[];
  pipes: GraphPipe[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const titles = new Map(nodes.map((node) => [node.id, node.title]));
    const targets = new Map<string, string[]>();
    for (const pipe of pipes) {
      if (!pipe.fromNodeId || !pipe.toNodeId) continue;
      const title = titles.get(pipe.toNodeId);
      if (title) targets.set(pipe.fromNodeId, [...(targets.get(pipe.fromNodeId) ?? []), title]);
    }
    const search = query.trim().toLowerCase();
    return nodes.filter((node) => `${node.title} ${stepTypeLabel(node.type)}`.toLowerCase().includes(search))
      .map((node) => ({ ...node, next: targets.get(node.id)?.join(", ") }));
  }, [nodes, pipes, query]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <SearchInput aria-label="Filter steps" placeholder="Filter steps" value={query} onChange={(event) => setQuery(event.target.value)} onClear={() => setQuery("")} className="max-w-72" />
        <span className="shrink-0 t-caption text-muted-foreground" aria-live="polite">{rows.length} {rows.length === 1 ? "step" : "steps"}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[420px] border-separate border-spacing-0 text-left t-caption">
          <caption className="sr-only">Workflow steps and their outgoing connections</caption>
          <thead className="sticky top-0 bg-background text-muted-foreground">
            <tr>
              <th scope="col" className="border-y border-border px-4 py-2 font-medium sm:px-6">Step</th>
              <th scope="col" className="border-y border-border px-4 py-2 font-medium">Type</th>
              <th scope="col" className="border-y border-border px-4 py-2 font-medium">Connects to</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((node) => (
              <tr key={node.id} className={cn("hover:bg-state-hover", selectedId === node.id && "bg-muted")}>
                <th scope="row" className="border-b border-border px-4 sm:px-6">
                  <Button type="button" variant="ghost" size="sm" aria-pressed={selectedId === node.id} onClick={() => onSelect(node.id)} className="min-h-10 w-full justify-start rounded-6 px-0 py-2 text-left font-medium text-foreground">
                    {node.title}
                  </Button>
                </th>
                <td className="border-b border-border px-4 py-2"><StepType type={node.type} /></td>
                <td className="border-b border-border px-4 py-2 text-muted-foreground">{node.next ?? "None"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="px-4 py-6 t-body text-muted-foreground sm:px-6">{nodes.length ? "No matching steps." : "This workflow has no steps yet."}</p> : null}
      </div>
    </div>
  );
}
