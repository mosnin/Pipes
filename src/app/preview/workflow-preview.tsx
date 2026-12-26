"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { Position } from "@xyflow/react";
import { useTheme } from "next-themes";
import { Mark } from "@/components/brand/logo";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { StatusPill } from "@/components/editor/editor-ui";
import { traceEdgesFromSteps } from "@/components/editor/pipe_semantics";
import { collapseAwareGraph } from "@/components/editor/structure_model";
import { StepType, WorkflowSteps, WorkflowViewTabs, type WorkflowView } from "@/components/editor/workspace-view";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { simulateSystem } from "@/domain/simulation";
import { sampleData, sampleSystem } from "@/lib/convex/mockData";
import { cn } from "@/lib/utils";

const { nodes, ports } = sampleData;
const portById = new Map(ports.map((port) => [port.id, port]));
const nodeById = new Map(nodes.map((node) => [node.id, node]));
const pipes = sampleData.pipes.map((pipe) => ({
  ...pipe,
  fromNodeId: portById.get(pipe.fromPortId)?.nodeId,
  toNodeId: portById.get(pipe.toPortId)?.nodeId
}));

const DESCRIPTIONS: Record<string, string> = {
  n_input: "Receives a new customer support request.",
  n_classifier: "Classifies each incoming request by intent so the next step can check the payload.",
  n_guardrail: "Checks the payload before it reaches a reviewer.",
  n_approval: "Lets a teammate review the case before the workflow sends a reply.",
  n_output: "Returns the approved response to the caller.",
  n_unlinked: "A reusable billing workflow with no connections to this route."
};

type PreviewLayout = { x: number; y: number; source?: Position | null; target?: Position | null };

const DESKTOP_POSITIONS: PreviewLayout[] = [
  { x: 0, y: 0, target: null },
  { x: 268, y: 0 },
  { x: 536, y: 0, source: Position.Bottom },
  { x: 536, y: 168, target: Position.Top, source: Position.Left },
  { x: 268, y: 168, target: Position.Right, source: null },
  { x: 0, y: 304, target: null, source: null }
];
const MOBILE_POSITIONS: PreviewLayout[] = [
  { x: 0, y: 0, target: null },
  { x: 240, y: 0, source: Position.Bottom },
  { x: 240, y: 120, target: Position.Top, source: Position.Left },
  { x: 0, y: 120, target: Position.Right, source: Position.Bottom },
  { x: 0, y: 240, target: Position.Top, source: null },
  { x: 240, y: 240, target: null, source: null }
];

const mobileQuery = () => window.matchMedia("(max-width: 640px)");
function subscribeToSize(update: () => void) {
  const media = mobileQuery();
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

function previewGraph(positions: PreviewLayout[]) {
  const graph = collapseAwareGraph({
    nodes: nodes.map((node, index) => ({ ...node, position: positions[index] ?? node.position })),
    pipes,
    subsystems: []
  });
  return {
    flowNodes: graph.flowNodes.map((node, index) => ({
      ...node,
      data: { ...node.data, sourcePosition: positions[index]?.source, targetPosition: positions[index]?.target }
    })),
    flowEdges: graph.flowEdges.map((edge) => ({ ...edge, type: "smoothstep" }))
  };
}

const desktopGraph = previewGraph(DESKTOP_POSITIONS);
const mobileGraph = previewGraph(MOBILE_POSITIONS);

export function WorkflowPreview() {
  const [view, setView] = useState<WorkflowView>("graph");
  const [panel, setPanel] = useState("step");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | undefined>("n_classifier");
  const [selectedPipeId, setSelectedPipeId] = useState<string>();
  const [run, setRun] = useState<ReturnType<typeof simulateSystem>>();
  const { resolvedTheme, setTheme } = useTheme();
  const mobile = useSyncExternalStore(subscribeToSize, () => mobileQuery().matches, () => false);
  const graph = mobile ? mobileGraph : desktopGraph;
  const selectedNode = selectedId ? nodeById.get(selectedId) : undefined;
  const selectedPipe = pipes.find((pipe) => pipe.id === selectedPipeId);
  const flowEdges = useMemo(() => {
    const traced = new Set(run ? traceEdgesFromSteps(run.steps, pipes) : []);
    return graph.flowEdges.map((edge) => traced.has(edge.id) ? { ...edge, data: { tone: "positive" } } : edge);
  }, [graph, run]);

  const inspect = (id: string) => {
    setSelectedId(id);
    setSelectedPipeId(undefined);
    setInspectorOpen(true);
    setPanel("step");
  };
  const simulate = () => {
    setRun(simulateSystem(sampleSystem, nodes, ports, sampleData.pipes, {}));
    setInspectorOpen(true);
    setPanel("simulation");
  };

  return (
    <main className="flex min-h-dvh flex-col bg-background text-foreground md:h-dvh md:overflow-hidden">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-border px-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <div className="flex min-h-14 items-center gap-3">
          <Mark size={24} />
          <span className="t-body-strong">Fabric1</span>
        </div>
        <div className="col-span-2 row-start-2 justify-self-center md:col-span-1 md:col-start-2 md:row-start-1">
          <WorkflowViewTabs value={view} onChange={setView} />
        </div>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 md:col-start-3">
          <Button variant="ghost" size="sm" aria-label="Toggle appearance" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>Theme</Button>
          <Button variant="ghost" size="sm" aria-pressed={inspectorOpen} aria-controls="preview-inspector" onClick={() => setInspectorOpen((value) => !value)}>Inspector</Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <section aria-label={view === "graph" ? "Workflow graph" : "Workflow table"} className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 pb-3 pt-5 sm:px-6 lg:px-8">
            <div>
              <p className="mb-2 t-caption text-muted-foreground">Workflows <span aria-hidden="true">/</span> Sample</p>
              <h1 className="t-title-1">Support triage router</h1>
              <p className="mt-1 t-caption text-muted-foreground">Follow a support request from intake to a reviewed reply.</p>
            </div>
            <Button variant="primary" size="sm" onClick={simulate}>Simulate</Button>
          </div>
          <div className="relative h-[48dvh] min-h-88 flex-1 md:h-auto md:min-h-0">
            <div className={cn("absolute inset-0", view !== "graph" && "invisible")} inert={view !== "graph"}>
              <EditorCanvas
                key={mobile ? "mobile" : "desktop"}
                initialNodes={graph.flowNodes}
                initialEdges={flowEdges}
                readOnly
                focusNodeId={selectedId}
                fitRequest={0}
                frameRequest={0}
                onSelectNode={(id) => { if (id) inspect(id); else setSelectedId(undefined); }}
                onSelectionChange={(_, edgeIds) => {
                  setSelectedPipeId(edgeIds[0]);
                  if (edgeIds.length) {
                    setInspectorOpen(true);
                    setPanel("step");
                  }
                }}
              />
            </div>
            {view === "table" ? (
              <div className="absolute inset-0 border-t border-border">
                <WorkflowSteps nodes={nodes} pipes={pipes} selectedId={selectedId} onSelect={inspect} />
              </div>
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border px-4 py-3 t-caption text-muted-foreground sm:px-6 lg:px-8">
            <span className="tabular-nums">{nodes.length} nodes · {pipes.length} pipes</span>
            <span>Sample workspace</span>
          </div>
        </section>

        <aside id="preview-inspector" aria-label="Workflow inspector" className={cn("min-w-0 overflow-auto border-t border-border bg-background md:w-78 md:shrink-0 md:border-l md:border-t-0 xl:w-88", !inspectorOpen && "hidden")}>
          <div className="px-4 pt-4 sm:px-6">
            <h2 className="t-title-3">Inspector</h2>
            <Tabs
              label="Inspector view"
              className="mt-2"
              value={panel}
              onValueChange={setPanel}
              items={[{ value: "step", label: "Details" }, { value: "simulation", label: "Simulation" }]}
            />
          </div>
          <div className="px-4 py-5 sm:px-6">
            {panel === "simulation" ? (
              run ? (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="t-title-4">Simulated route</h3>
                    <StatusPill tone={run.status === "success" ? "positive" : "caution"}>{run.status === "success" ? "Completed" : "Halted"}</StatusPill>
                  </div>
                  <ol className="divide-y divide-border">
                    {run.steps.map((step) => (
                      <li key={step.step}>
                        <Button type="button" variant="ghost" size="sm" onClick={() => inspect(step.nodeId)} className="min-h-10 w-full justify-start gap-3 rounded-6 px-0 text-left t-caption text-foreground">
                          <span className="w-4 text-right tabular-nums text-muted-foreground">{step.step}</span>
                          {nodeById.get(step.nodeId)?.title}
                        </Button>
                      </li>
                    ))}
                  </ol>
                  <p className="t-caption text-muted-foreground">A simulation follows the route without executing its steps.</p>
                </div>
              ) : <p className="t-caption text-muted-foreground">Simulate the workflow to see which steps the request follows.</p>
            ) : selectedNode ? (
              <div className="flex flex-col gap-5">
                <div>
                  <span className="t-caption"><StepType type={selectedNode.type} /></span>
                  <h3 className="mt-2 t-title-2">{selectedNode.title}</h3>
                  <p className="mt-2 t-body text-muted-foreground">{DESCRIPTIONS[selectedNode.id]}</p>
                </div>
                {selectedNode.config.model ? (
                  <dl className="flex items-center justify-between gap-3 border-t border-border pt-4 t-caption">
                    <dt className="text-muted-foreground">Model</dt>
                    <dd className="font-mono">{String(selectedNode.config.model)}</dd>
                  </dl>
                ) : null}
                <div className="border-t border-border pt-4">
                  <h4 className="mb-2 t-title-4">Ports</h4>
                  {selectedNode.portIds.length ? (
                    <dl className="divide-y divide-border t-caption">
                      {ports.filter((port) => port.nodeId === selectedNode.id).map((port) => (
                        <div key={port.id} className="flex items-center justify-between gap-3 py-2">
                          <dt className="font-mono">{port.label}</dt>
                          <dd className="text-muted-foreground">{port.direction} · {port.dataType}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : <p className="t-caption text-muted-foreground">This step has no ports.</p>}
                </div>
              </div>
            ) : selectedPipe ? (
              <div>
                <h3 className="t-title-2">Pipe</h3>
                <p className="mt-2 t-body text-muted-foreground">{nodeById.get(selectedPipe.fromNodeId ?? "")?.title} → {nodeById.get(selectedPipe.toNodeId ?? "")?.title}</p>
              </div>
            ) : <p className="t-caption text-muted-foreground">Select a node or pipe to see how it fits into the workflow.</p>}
          </div>
        </aside>
      </div>
    </main>
  );
}
