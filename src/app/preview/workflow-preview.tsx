"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Position } from "@xyflow/react";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { PathInspector } from "@/components/editor/path-review";
import { Quiet, SectionLabel, StatusPill, ToolButton, ToolbarRule, severityTone } from "@/components/editor/editor-ui";
import { collapseAwareGraph } from "@/components/editor/structure_model";
import { StepType, WorkflowSteps, WorkflowViewTabs, type WorkflowView } from "@/components/editor/workspace-view";
import { Button, SurfaceButton } from "@/components/ui/button";
import { Add, ArrowUndo, Delete, Download, Edit, Grid } from "@/components/ui/icon";
import { Tabs } from "@/components/ui/tabs";
import { serializePipesSchema } from "@/domain/pipes_schema_v1/serde";
import type { Trace } from "@/domain/simulation";
import { inspectPaths, type Walk } from "@/domain/simulation/paths";
import { validateSystem } from "@/domain/validation";
import { sampleSystem, sampleSystemId } from "@/lib/convex/mockData";
import { cn } from "@/lib/utils";
import { accepts, coordinates, portable, sends, type Command, type Draft, type Simulation, type Workflow } from "./workflow";
import { WorkflowTools, type Prompt } from "./workflow-tools";

const mobileQuery = () => window.matchMedia("(max-width: 640px)");
function subscribeToSize(update: () => void) {
  const media = mobileQuery();
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

function previewGraph(draft: Draft, narrow: boolean) {
  const positions = coordinates(draft, narrow);
  const nodes = draft.nodes.map((node) => ({ ...node, position: positions.get(node.id)! }));
  const graph = collapseAwareGraph({ nodes, pipes: draft.pipes, subsystems: [] });
  function toward(id: string, peer: string | undefined, fallback: Position) {
    if (!peer) return fallback;
    const here = positions.get(id)!;
    const there = positions.get(peer)!;
    const dx = there.x - here.x, dy = there.y - here.y;
    if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? Position.Left : Position.Right;
    return dy < 0 ? Position.Top : Position.Bottom;
  }
  return {
    flowNodes: graph.flowNodes.map((node, i) => {
      const target = draft.pipes.find((p) => p.toNodeId === node.id)?.fromNodeId;
      const source = draft.pipes.find((p) => p.fromNodeId === node.id)?.toNodeId;
      const input = accepts(nodes[i].type) ? toward(node.id, target, Position.Left) : null;
      const output = sends(nodes[i].type) ? toward(node.id, source, Position.Right) : null;
      return { ...node, data: { ...node.data, targetPosition: input, sourcePosition: output && input === output
        ? (input === Position.Bottom ? Position.Top : Position.Bottom) : output } };
    }),
    flowEdges: graph.flowEdges.map((edge) => ({ ...edge, type: "smoothstep" }))
  };
}

function download(draft: Draft) {
  const blob = new Blob([serializePipesSchema(portable(draft))], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (draft.name.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 64) || "workflow") + ".pipes.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type PreviewProps = {
  workflow: Workflow;
  history?: boolean;
  recorded?: Simulation;
  runs: () => Array<{ id: string; label: string; steps: number; version?: string }>;
  onSimulate: (walk?: Walk) => Trace;
  change: () => void;
};

export function WorkflowPreview({ history, recorded, runs, workflow, onSimulate, change }: PreviewProps) {
  const current = useSyncExternalStore(workflow.subscribe, workflow.read, workflow.read);
  const draft = recorded?.snapshot ?? current;
  const { nodes, pipes, ports } = draft;
  const [view, setView] = useState<WorkflowView>("graph");
  const [panel, setPanel] = useState(recorded ? "simulation" : history ? "runs" : "step");
  const [open, setOpen] = useState(true);
  const [selectedId, setSelectedId] = useState<string | undefined>(history || recorded ? undefined : "n_classifier");
  const [pipeId, setPipeId] = useState<string>();
  const [prompt, ask] = useState<Prompt>();
  const [fit, refit] = useState(0);
  const [error, warn] = useState("");
  const [priority, prioritize] = useState<string>();
  const [record, remember] = useState<Simulation | undefined>(recorded);
  const inspector = useRef<HTMLElement>(null);
  const run = record?.snapshot === draft ? record.trace : undefined;
  const mobile = useSyncExternalStore(subscribeToSize, () => mobileQuery().matches, () => false);
  const graph = useMemo(() => previewGraph(draft, mobile), [draft, mobile]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNode = selectedId ? nodeById.get(selectedId) : undefined;
  const selectedPipe = pipes.find((pipe) => pipe.id === pipeId);
  const review = useMemo(() => inspectPaths(nodes, pipes, priority), [nodes, pipes, priority]);
  const report = useMemo(() => validateSystem(sampleSystem, nodes, ports, pipes), [nodes, ports, pipes]);
  const flowEdges = useMemo(() => {
    const traced = new Set(panel === "simulation" ? run?.pipeIds : []);
    return graph.flowEdges.map((edge) => traced.has(edge.id)
      ? { ...edge, data: { tone: run?.status === "success" ? "positive" : "traced" } } : edge);
  }, [graph, run, panel]);

  function display(tab: string, reveal = false) {
    setPanel(tab);
    setOpen(true);
    requestAnimationFrame(() => {
      inspector.current?.scrollTo(0, 0);
      if (reveal && window.innerWidth < 768) inspector.current?.scrollIntoView({ block: "start" });
    });
  }
  function inspect(id: string, reveal = false) {
    setSelectedId(id);
    setPipeId(undefined);
    display("step", reveal);
  }
  function inspectPipe(id: string) {
    setSelectedId(undefined);
    setPipeId(id);
    display("step");
  }
  function simulate(walk?: Walk) {
    remember({ snapshot: draft, trace: onSimulate(walk), through: walk?.through });
    display("simulation", true);
  }
  function save(command: Command) {
    const next = workflow.apply(command);
    warn("");
    ask(undefined);
    if (command.action === "move") return;
    if (next === draft) return;
    change();
    prioritize(undefined);
    remember(undefined);
    if (command.action !== "name" && command.action !== "edit") refit((i) => i + 1);
    if (command.action === "insert") inspect(next.nodes.at(-1)!.id, true);
    if (command.action === "link") inspectPipe(next.pipes.at(-1)!.id);
    if (command.action === "delete" || command.action === "undo" || command.action === "redo") {
      if (!next.nodes.some((n) => n.id === selectedId)) setSelectedId(undefined);
      if (!next.pipes.some((p) => p.id === pipeId)) setPipeId(undefined);
      setPanel("step");
    }
  }
  function direct(command: Command) {
    if (recorded) return;
    try { save(command); } catch (e) { warn(e instanceof Error ? e.message : "Could not apply this change."); }
  }
  function insert(nodeId?: string, edgeId?: string) {
    if (edgeId) return ask({ type: "insert", placement: { split: edgeId } });
    const node = nodeById.get(nodeId ?? "");
    if (!node || (!sends(node.type) && !accepts(node.type))) return ask({ type: "insert", placement: {} });
    const after = sends(node.type);
    const links = pipes.filter((p) => (after ? p.fromNodeId : p.toNodeId) === node.id);
    const placement = links.length === 1 ? { split: links[0].id } : after ? { after: node.id } : { before: node.id };
    ask({ type: "insert", placement });
  }
  const shortcut = useEffectEvent((e: KeyboardEvent) => {
    if (recorded || prompt || e.defaultPrevented || document.querySelector('[role="dialog"],[role="menu"]') ||
      (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable="true"]'))) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      direct({ action: e.shiftKey ? "redo" : "undo" });
    }
    if ((e.key === "Backspace" || e.key === "Delete") && e.target instanceof Element && e.target.closest(".react-flow")) {
      e.preventDefault();
      direct({ action: "delete", nodes: selectedNode ? [selectedNode.id] : [], pipes: pipeId ? [pipeId] : [] });
    }
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => shortcut(e);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  const items = [
    { value: "step", label: "Details" },
    { value: "checks", label: "Checks", count: report.issues.length },
    { value: "simulation", label: "Simulation" },
    { value: "runs", label: "History" }
  ];

  return <div className="sample-editor">
    <header className="sample-editor-heading">
      <div className="min-w-0">
        <h1 className="flex items-center gap-1"><span className="max-w-[min(80vw,26rem)] truncate">{draft.name}</span>
          {!recorded && <ToolButton label="Rename workflow" onClick={() => ask({ type: "name" })}><Edit size={14} /></ToolButton>}
        </h1>
        <p>{recorded ? "Simulated run · " + draft.id + " · Read only" : sampleSystem.description}</p>
      </div>
      <WorkflowViewTabs value={view} onChange={setView} />
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" aria-pressed={open} aria-controls="preview-inspector" onClick={() => setOpen(!open)}>Inspector</Button>
        {recorded ? <Button asChild variant="secondary" size="sm"><a href="#/dashboard">Open draft</a></Button>
          : <Button variant="primary" size="sm" onClick={() => simulate()}>Simulate</Button>}
      </div>
    </header>
    <div className="sample-tools">
      {!recorded && <>
        <Button size="sm" variant="secondary" onClick={() => insert(selectedNode?.id, selectedPipe?.id)}><Add size={14} /> Insert step</Button>
        <ToolButton label="Undo" disabled={!workflow.canUndo()} onClick={() => direct({ action: "undo" })}><ArrowUndo size={16} /></ToolButton>
        <ToolButton label="Redo" disabled={!workflow.canRedo()} onClick={() => direct({ action: "redo" })}><span className="inline-flex -scale-x-100"><ArrowUndo size={16} /></span></ToolButton>
        <span className="hidden sm:flex"><ToolbarRule /></span>
        <ToolButton label="Arrange steps" onClick={() => { direct({ action: "arrange" }); setView("graph"); }}><Grid size={16} /></ToolButton>
      </>}
      <ToolButton label="Export workflow" onClick={() => download(draft)}><Download size={16} /></ToolButton>
      <span className="ml-2 hidden sm:inline">{nodes.length} nodes · {pipes.length} pipes</span>
      {recorded ? <a href="#/monitor">All runs</a> : <a href={"#/systems?workflow=" + sampleSystemId}>Use in system</a>}
    </div>
    {error && <p role="alert" className="px-4 py-2 t-caption text-critical-text">{error}</p>}
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <section aria-label={view === "graph" ? "Workflow graph" : "Workflow table"} className="flex min-w-0 flex-1 flex-col">
        <div className="relative h-[53dvh] min-h-96 flex-1 md:h-auto md:min-h-0">
          <div className={cn("absolute inset-0", view !== "graph" && "invisible")} inert={view !== "graph"}>
            <EditorCanvas
              key={mobile ? "mobile" : "desktop"}
              initialNodes={graph.flowNodes}
              initialEdges={flowEdges}
              readOnly={!!recorded || mobile}
              focusNodeId={selectedId}
              fitRequest={fit}
              frameRequest={0}
              onSelectNode={(id) => {
                if (!id) setSelectedId(undefined);
                else if (id !== selectedId || !open) inspect(id);
              }}
              onSelectionChange={(_, edgeIds) => {
                if (edgeIds.length) inspectPipe(edgeIds[0]);
                else setPipeId(undefined);
              }}
              onConnect={(source, target) => direct({ action: "link", source, target })}
              onMove={(id, x, y) => direct({ action: "move", id, x, y })}
              onRequestInsert={recorded ? undefined : ({ nodeId, edgeId }) => insert(nodeId, edgeId)}
            />
          </div>
          {!nodes.length && !recorded && view === "graph" && <div className="absolute inset-0 grid place-items-center">
            <Button variant="secondary" onClick={() => insert()}>Add a starting step</Button>
          </div>}
          {view === "table" && <div className="absolute inset-0 border-t border-border">
            <WorkflowSteps nodes={nodes} pipes={pipes} selectedId={selectedId} onSelect={(id) => inspect(id, true)} />
          </div>}
        </div>
      </section>

      <aside ref={inspector} id="preview-inspector" aria-label="Workflow inspector"
        className={cn("min-w-0 overflow-auto border-t border-border bg-background md:w-72 md:shrink-0 md:border-l md:border-t-0 xl:w-80", !open && "hidden")}>
        <div className="pt-3">
          <h2 className="t-body-strong">Inspector</h2>
          <Tabs label="Inspector view" className="mt-1" value={panel} onValueChange={setPanel} items={items} />
        </div>
        <div className="grid min-w-0 gap-4 py-4">
          {panel === "simulation" ? <>
            {run && <div className="flex items-center justify-between gap-2">
              <h3 className="t-title-4">Simulated route</h3>
              <StatusPill tone={run.status === "success" ? "positive" : "caution"}>{run.status === "success" ? "Completed" : "Halted"}</StatusPill>
            </div>}
            <PathInspector nodes={nodes} pipes={pipes} trace={run} review={review} readOnly={!!recorded}
              selection={record?.through} choose={simulate} show={(id) => inspect(id)}
              focus={recorded ? undefined : (id) => {
                prioritize(id);
                simulate(inspectPaths(nodes, pipes, id).examples.find((e) => e.through === id));
              }} />
            {!run && <Button variant="secondary" size="sm" onClick={() => simulate()}>Trace default route</Button>}
          </> : panel === "checks" ? <>
            {!report.issues.length && <Quiet>No port or connection issues found.</Quiet>}
            {report.issues.map((item) => <div className="grid gap-1" key={item.id}>
              <div><StatusPill tone={severityTone(item.severity)}>{item.severity}</StatusPill></div>
              <SurfaceButton surface="libraryEntry" type="button" onClick={() => item.nodeId ? inspect(item.nodeId) : item.pipeId && inspectPipe(item.pipeId)}>
                <span className="break-words t-body text-ink-2">{item.message}</span>
              </SurfaceButton>
            </div>)}
          </> : panel === "runs" ? <RunList items={runs()} />
          : selectedNode ? <>
            <div className="min-w-0 break-words">
              <span className="t-caption"><StepType type={selectedNode.type} /></span>
              <h3 className="mt-2 t-title-2">{selectedNode.title}</h3>
              <p className="mt-2 whitespace-pre-wrap t-body text-muted-foreground">{selectedNode.description}</p>
            </div>
            {!recorded && <div className="flex flex-wrap items-center gap-1">
              <Button variant="secondary" size="sm" onClick={() => ask({ type: "edit", id: selectedNode.id })}>Edit step</Button>
              {sends(selectedNode.type) && <Button variant="ghost" size="sm" onClick={() => ask({ type: "link", id: selectedNode.id })}>Connect</Button>}
              <ToolButton label="Remove step" onClick={() => direct({ action: "delete", nodes: [selectedNode.id] })}><Delete size={16} /></ToolButton>
            </div>}
            {selectedNode.config.model && <dl className="flex items-center justify-between gap-3 border-t border-border pt-4 t-caption">
              <dt className="text-muted-foreground">Model</dt>
              <dd className="font-mono">{String(selectedNode.config.model)}</dd>
            </dl>}
            <div className="border-t border-border pt-3">
              <SectionLabel>Ports</SectionLabel>
              {selectedNode.portIds.length ? <dl className="divide-y divide-border t-caption">
                {ports.filter((port) => port.nodeId === selectedNode.id).map((port) => (
                  <div key={port.id} className="flex items-center justify-between gap-3 py-2">
                    <dt className="font-mono">{port.label}</dt>
                    <dd className="text-muted-foreground">{port.direction} · {port.dataType}</dd>
                  </div>
                ))}
              </dl> : <Quiet>No ports on this step.</Quiet>}
            </div>
            <div className="min-w-0">
              <SectionLabel>Connections</SectionLabel>
              {pipes.filter((p) => p.fromNodeId === selectedNode.id || p.toNodeId === selectedNode.id).map((p) =>
                <SurfaceButton key={p.id} surface="row" type="button" onClick={() => inspectPipe(p.id)}>
                  <span className="truncate">{nodeById.get(p.fromNodeId)?.title} → {nodeById.get(p.toNodeId)?.title}</span>
                </SurfaceButton>)}
              {!recorded && sends(selectedNode.type) && <Button size="sm" variant="ghost" onClick={() => ask({ type: "insert", placement: { after: selectedNode.id } })}>
                <Add size={14} /> Add a branch
              </Button>}
            </div>
          </> : selectedPipe ? <>
            <div className="break-words">
              <h3 className="t-title-2">Pipe</h3>
              <p className="mt-2 t-body text-muted-foreground">{nodeById.get(selectedPipe.fromNodeId)?.title} → {nodeById.get(selectedPipe.toNodeId)?.title}</p>
            </div>
            {!recorded && <div className="flex flex-col items-start gap-2">
              <Button variant="secondary" size="sm" onClick={() => insert(undefined, selectedPipe.id)}>Insert between steps</Button>
              <Button variant="ghost" size="sm" onClick={() => {
                const example = inspectPaths(nodes, pipes, selectedPipe.id).examples.find((e) => e.through === selectedPipe.id);
                if (!example) return warn("This pipe is not reachable from the starting step.");
                prioritize(selectedPipe.id);
                simulate(example);
              }}>Trace this pipe</Button>
              <Button variant="ghost" size="sm" onClick={() => direct({ action: "delete", pipes: [selectedPipe.id] })}>Remove pipe</Button>
            </div>}
          </> : <>
            <Quiet>Select a step or pipe to inspect it.</Quiet>
            {!recorded && <Button size="sm" onClick={() => insert()} variant="secondary">Add independent step</Button>}
          </>}
        </div>
      </aside>
    </div>
    {prompt && !recorded && <WorkflowTools draft={draft} prompt={prompt} cancel={() => ask(undefined)} submit={save} />}
  </div>;
}

function RunList({ items }: { items: ReturnType<PreviewProps["runs"]> }) {
  if (!items.length) return <Quiet>No simulated routes in this workspace yet.</Quiet>;
  return <div className="grid min-w-0 gap-1">
    <SectionLabel>Simulations</SectionLabel>
    {items.map((r) => <a className="grid min-w-0 gap-1 border-b border-border py-2 hover:underline" key={r.id} href={"#/runs/" + r.id}>
      <span className="truncate t-body">{r.label}</span>
      <span className="t-caption text-ink-3">{r.steps} steps · {r.version}</span>
    </a>)}
  </div>;
}
