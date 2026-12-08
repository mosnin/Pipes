"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PageShell } from "@/components/layouts/archetypes";
import { callApi } from "@/components/runs/run-format";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { FilterChip } from "@/components/ui/filter-chip";
import { GroupedList, GroupedRow } from "@/components/ui/grouped-list";
import { Field, Input, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Panel, SectionTitle } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { addFlow, addLink, addNode, moveNode, removeEdge, removeNode, updateEdge, updateNode, type AddableKind } from "@/domain/dynamics/edit";
import type { CheckReport, RunReport } from "@/domain/dynamics/report";
import type { SystemModel } from "@/domain/dynamics/service";
import type { DelayOrder, GraphEdge, GraphNode, Polarity, Position, SystemGraph } from "@/domain/dynamics/types";
import { BehaviourChart } from "./behaviour-chart";
import { Diagram } from "./diagram";
import { Term } from "./term";

type Tool = "select" | "link" | "flow";
type Selection = { type: "node" | "edge"; id: string } | null;

const KIND_TERM: Record<GraphNode["kind"], string> = { stock: "stock", flow: "flow", auxiliary: "auxiliary", constant: "constant", cloud: "cloud", agent: "agent-node", system: "system-node" };
const KIND_LABEL: Record<GraphNode["kind"], string> = { stock: "Stock", flow: "Flow", auxiliary: "Auxiliary", constant: "Constant", cloud: "Cloud", agent: "Agent", system: "System" };
const ADD: { kind: AddableKind; label: string }[] = [
  { kind: "stock", label: "Stock" },
  { kind: "auxiliary", label: "Auxiliary" },
  { kind: "constant", label: "Constant" },
  { kind: "agent", label: "Agent" },
  { kind: "cloud", label: "Cloud" }
];
const POLARITY_TERM = { R: "reinforcing-loop", B: "balancing-loop", U: "loop-polarity" } as const;

/**
 * A system model: the stock and flow drawing, what the engine says about it as
 * it changes, and a run's behaviour over time with the loop in control marked.
 * Saving is compare and set on rev; analysis never saves anything.
 */
export function ModelEditor({ model: initial, check: initialCheck, canEdit }: { model: SystemModel; check: CheckReport; canEdit: boolean }): ReactNode {
  const router = useRouter();
  const toast = useToast();
  const [model, setModel] = useState(initial);
  const [graph, setGraph] = useState<SystemGraph>(initial.graph);
  const [check, setCheck] = useState(initialCheck);
  const [tool, setTool] = useState<Tool>("select");
  const [selected, setSelected] = useState<Selection>(null);
  const [pending, setPending] = useState<string | Position | null>(null);
  const [run, setRun] = useState<RunReport | null>(null);
  const [phase, setPhase] = useState(0);
  const [shown, setShown] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<"save" | "run" | "delete" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dirty = graph !== model.graph;
  const first = useRef(true);

  // Check what is on screen as it changes, so loops and problems follow the drawing.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const timer = setTimeout(async () => {
      const result = await callApi<CheckReport>("/api/dynamics/check", { method: "POST", body: { graph } });
      if (result.ok) setCheck(result.data);
    }, 350);
    return () => clearTimeout(timer);
  }, [graph]);

  const names = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n.name])), [graph]);
  const node = selected?.type === "node" ? graph.nodes.find((n) => n.id === selected.id) : undefined;
  const edge = selected?.type === "edge" ? graph.edges.find((e) => e.id === selected.id) : undefined;
  const dominant = run?.dominance.phases[phase]?.loop ?? null;
  const loops = (run?.loops ?? check.loops).map((l) => ({ id: l.id, label: l.label, polarity: l.polarity as "R" | "B" | "U", nodes: l.nodes }));
  const stocks = graph.nodes.filter((n) => n.kind === "stock").map((n) => n.id);
  const variables = shown ?? stocks.slice(0, 4);

  function edit(next: SystemGraph) {
    setGraph(next);
    setRun(null);
  }

  function center(): Position {
    const xs = graph.nodes.map((n) => n.position?.x ?? 0);
    const ys = graph.nodes.map((n) => n.position?.y ?? 0);
    const x = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 300;
    const y = ys.length ? Math.max(...ys) + 100 : 200;
    return { x: Math.round(x + (graph.nodes.length % 5) * 20), y: Math.round(y) };
  }

  function add(kind: AddableKind) {
    const made = addNode(graph, kind, center());
    edit(made.graph);
    setSelected({ type: "node", id: made.id });
    setTool("select");
  }

  function press(target: string | Position) {
    if (tool === "select") {
      if (typeof target === "string") setSelected({ type: "node", id: target });
      return;
    }
    if (pending === null) {
      if (tool === "link" && typeof target !== "string") return;
      setPending(target);
      return;
    }
    if (tool === "link" && typeof pending === "string" && typeof target === "string") {
      const made = addLink(graph, pending, target);
      if (made.id) {
        edit(made.graph);
        setSelected({ type: "edge", id: made.id });
      }
    }
    if (tool === "flow") {
      const made = addFlow(graph, pending, target);
      edit(made.graph);
      setSelected({ type: "node", id: made.id });
    }
    setPending(null);
    setTool("select");
  }

  async function save() {
    setBusy("save");
    const result = await callApi<{ model: SystemModel; check: CheckReport }>(`/api/models/${model.id}`, { method: "PUT", body: { rev: model.rev, graph } });
    setBusy(null);
    if (!result.ok) return toast(result.message, { tone: "error" });
    setModel(result.data.model);
    setGraph(result.data.model.graph);
    setCheck(result.data.check);
    toast("Model saved");
  }

  async function simulate() {
    setBusy("run");
    const result = await callApi<RunReport>("/api/dynamics/simulate", { method: "POST", body: { graph, points: 240 } });
    setBusy(null);
    if (!result.ok) return toast(result.message, { tone: "error" });
    if (!result.data.ok) return toast(result.data.errors[0]?.message ?? "The model did not run.", { tone: "error" });
    setRun(result.data);
    setPhase(0);
  }

  async function remove() {
    setBusy("delete");
    const result = await callApi(`/api/models/${model.id}`, { method: "DELETE" });
    setBusy(null);
    if (!result.ok) return toast(result.message, { tone: "error" });
    router.push("/models");
  }

  const hint = tool === "link" ? (pending ? "Now choose what it affects." : "Choose the cause.") : tool === "flow" ? (pending ? "Now choose where it flows to, a stock or an empty spot." : "Choose where it flows from, a stock or an empty spot.") : null;

  return (
    <PageShell measure="bleed">
      <PageHeader
        kicker={<Term id="stock-and-flow-diagram">System model</Term>}
        title={model.name}
        description={model.description || undefined}
        actions={
          <>
            <Button loading={busy === "run"} disabled={!check.ok} onClick={simulate}>
              Run
            </Button>
            {canEdit ? (
              <Button variant="primary" loading={busy === "save"} disabled={!dirty} onClick={save}>
                Save
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          {canEdit ? (
            <div className="hidden flex-wrap items-center gap-2 md:flex">
              <Segmented<Tool>
                label="Tool"
                value={tool}
                onValueChange={(t) => {
                  setTool(t);
                  setPending(null);
                }}
                options={[
                  { value: "select", label: "Select" },
                  { value: "link", label: "Link" },
                  { value: "flow", label: "Flow" }
                ]}
              />
              <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
              {ADD.map((a) => (
                <Button key={a.kind} size="xs" variant="ghost" onClick={() => add(a.kind)}>
                  {a.label}
                </Button>
              ))}
              {hint ? <span className="t-caption text-muted-foreground">{hint}</span> : null}
            </div>
          ) : null}

          <div className="hidden overflow-x-auto rounded-14 border border-border bg-card md:block">
            <Diagram
              graph={graph}
              loops={loops}
              dominant={dominant}
              selected={selected}
              pending={typeof pending === "string" ? pending : null}
              draggable={canEdit && tool === "select"}
              onSelect={(s) => tool === "select" && setSelected(s)}
              onNodePress={(id) => press(id)}
              onCanvasPress={(at) => tool === "flow" && press(at)}
              onMove={(id, at) => edit(moveNode(graph, id, at))}
            />
          </div>

          {/* Phones get the model as a list: the drawing does not fit a 375px screen. */}
          <div className="md:hidden">
            <SectionTitle>Parts</SectionTitle>
            <GroupedList aria-label="Model parts">
              {graph.nodes
                .filter((n) => n.kind !== "cloud")
                .map((n) => (
                  <GroupedRow key={n.id} title={n.name} subtitle={`${KIND_LABEL[n.kind]}${formula(n) ? ` · ${formula(n)}` : ""}`} onClick={() => setSelected({ type: "node", id: n.id })} />
                ))}
            </GroupedList>
          </div>

          {run ? (
            <Panel
              label={<Term id="behaviour-over-time-graph">Behaviour over time</Term>}
              action={
                <Button size="xs" variant="ghost" onClick={() => setRun(null)}>
                  Close
                </Button>
              }
            >
              <div className="mb-4 flex flex-wrap gap-1.5">
                {graph.nodes
                  .filter((n) => run.series[n.id] && n.kind !== "cloud")
                  .map((n) => (
                    <FilterChip
                      key={n.id}
                      active={variables.includes(n.id)}
                      onClick={() => setShown(variables.includes(n.id) ? variables.filter((v) => v !== n.id) : [...variables, n.id].slice(-4))}
                    >
                      {n.name}
                    </FilterChip>
                  ))}
              </div>
              <BehaviourChart run={run} variables={variables} names={names} phase={phase} onPhase={setPhase} />
            </Panel>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-col gap-6">
          {node && canEdit ? (
            <NodeInspector key={node.id} node={node} onChange={(patch) => edit(updateNode(graph, node.id, patch))} onRemove={() => { edit(removeNode(graph, node.id)); setSelected(null); }} />
          ) : edge && canEdit ? (
            <EdgeInspector key={edge.id} edge={edge} names={names} onChange={(patch) => edit(updateEdge(graph, edge.id, patch))} onRemove={() => { edit(removeEdge(graph, edge.id)); setSelected(null); }} />
          ) : null}

          <section>
            <SectionTitle>
              <Term id="feedback-loop">Loops</Term>
            </SectionTitle>
            {loops.length ? (
              <GroupedList aria-label="Feedback loops">
                {loops.map((l) => (
                  <GroupedRow
                    key={l.id}
                    title={
                      <span className={dominant && dominant !== l.id ? "text-ink-3" : undefined}>
                        {l.label} <Term id={POLARITY_TERM[l.polarity]} className="font-normal text-muted-foreground">{l.polarity === "R" ? "reinforcing" : l.polarity === "B" ? "balancing" : "polarity unknown"}</Term>
                      </span>
                    }
                    subtitle={l.nodes.map((id) => names.get(id) ?? id).join(", ")}
                  />
                ))}
              </GroupedList>
            ) : (
              <p className="t-caption text-muted-foreground">No feedback loops yet.</p>
            )}
          </section>

          {check.errors.length || check.warnings.length ? (
            <section>
              <SectionTitle>{check.errors.length ? "Before it can run" : "Advice"}</SectionTitle>
              <GroupedList aria-label="Problems">
                {[...check.errors, ...check.warnings].slice(0, 12).map((p, i) => (
                  <GroupedRow
                    key={`${p.code}-${i}`}
                    title={<span className={p.severity === "error" ? "text-critical-text" : "text-ink-2"}>{p.message}</span>}
                    onClick={p.nodeId ? () => setSelected({ type: "node", id: p.nodeId! }) : p.edgeId ? () => setSelected({ type: "edge", id: p.edgeId! }) : undefined}
                  />
                ))}
              </GroupedList>
            </section>
          ) : null}

          {!node && !edge && canEdit ? (
            <section className="flex flex-col gap-3">
              <SectionTitle>
                <Term id="time-step">Time</Term>
              </SectionTitle>
              <div className="grid grid-cols-3 gap-2">
                <NumberField label="Start" value={graph.time.start} onChange={(v) => edit({ ...graph, time: { ...graph.time, start: v } })} />
                <NumberField label="Stop" value={graph.time.stop} onChange={(v) => edit({ ...graph, time: { ...graph.time, stop: v } })} />
                <NumberField label="Step" value={graph.time.dt} onChange={(v) => edit({ ...graph, time: { ...graph.time, dt: v } })} />
              </div>
              <Segmented<"euler" | "rk4">
                label="Integration"
                value={graph.method}
                onValueChange={(m) => edit({ ...graph, method: m })}
                options={[
                  { value: "euler", label: "Euler" },
                  { value: "rk4", label: "RK4" }
                ]}
              />
              <Button variant="ghost" size="xs" className="self-start" loading={busy === "delete"} onClick={() => setConfirmDelete(true)}>
                Delete model
              </Button>
            </section>
          ) : null}
        </aside>
      </div>
      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Delete this model?" description="It cannot be brought back." confirmLabel="Delete" destructive onConfirm={remove} />
    </PageShell>
  );
}

function formula(n: GraphNode): string {
  if (n.kind === "stock") return `starts at ${n.initial}`;
  if (n.kind === "flow" || n.kind === "auxiliary") return n.equation;
  if (n.kind === "constant") return String(n.value);
  if (n.kind === "agent") return n.rule;
  return "";
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const id = `f-${label.toLowerCase()}`;
  return (
    <Field label={label} htmlFor={id}>
      <Input
        id={id}
        inputMode="decimal"
        value={text}
       
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(v)) onChange(v);
        }}
      />
    </Field>
  );
}

function NodeInspector({ node, onChange, onRemove }: { node: GraphNode; onChange: (patch: Partial<GraphNode>) => void; onRemove: () => void }) {
  const text = (label: string, key: string, value: string, multiline = false) => (
    <Field label={label} htmlFor={`n-${key}`}>
      {multiline ? (
        <Textarea id={`n-${key}`} rows={3} defaultValue={value} onChange={(e) => onChange({ [key]: e.target.value } as Partial<GraphNode>)} />
      ) : (
        <Input id={`n-${key}`} defaultValue={value} onChange={(e) => onChange({ [key]: e.target.value } as Partial<GraphNode>)} />
      )}
    </Field>
  );
  return (
    <Panel label={<Term id={KIND_TERM[node.kind]}>{KIND_LABEL[node.kind]}</Term>}>
      <div className="flex flex-col gap-3">
        {node.kind !== "cloud" ? text("Name", "name", node.name) : null}
        {node.kind === "stock" ? text("Starts at", "initial", node.initial) : null}
        {node.kind === "flow" || node.kind === "auxiliary" ? text("Equation", "equation", node.equation, true) : null}
        {node.kind === "agent" ? text("Decision rule", "rule", node.rule, true) : null}
        {node.kind === "constant" ? (
          <Field label="Value" htmlFor="n-value">
            <Input id="n-value" inputMode="decimal" defaultValue={String(node.value)} onChange={(e) => Number.isFinite(Number(e.target.value)) && e.target.value.trim() && onChange({ value: Number(e.target.value) } as Partial<GraphNode>)} />
          </Field>
        ) : null}
        {"unit" in node || node.kind === "stock" || node.kind === "flow" || node.kind === "auxiliary" || node.kind === "constant" || node.kind === "agent" ? text("Unit", "unit", (node as { unit?: string }).unit ?? "") : null}
        {node.kind === "agent" ? <p className="t-caption text-muted-foreground"><Term id="bounded-rationality">It sees only what links into it.</Term></p> : null}
        <Button size="xs" variant="ghost" className="self-start" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </Panel>
  );
}

function EdgeInspector({ edge, names, onChange, onRemove }: { edge: GraphEdge; names: Map<string, string>; onChange: (patch: Partial<GraphEdge>) => void; onRemove: () => void }) {
  const delay = edge.delay;
  return (
    <Panel label={<Term id={edge.kind === "material" ? "material-link" : "information-link"}>{edge.kind === "material" ? "Pipe" : "Link"}</Term>}>
      <div className="flex flex-col gap-3">
        <p className="t-caption text-ink-2">
          {names.get(edge.from) ?? edge.from} to {names.get(edge.to) ?? edge.to}
        </p>
        {edge.kind === "information" ? (
          <Segmented<Polarity>
            label="Polarity"
            value={edge.polarity ?? "?"}
            onValueChange={(p) => onChange({ polarity: p })}
            options={[
              { value: "+", label: "+" },
              { value: "-", label: "−" },
              { value: "?", label: "Unknown" }
            ]}
          />
        ) : null}
        <Field label="Delay" htmlFor="e-delay">
          <Select
            id="e-delay"
            value={delay ? String(delay.order) : "none"}
            onValueChange={(v) => onChange(v === "none" ? { delay: undefined } : { delay: { order: (v === "pipeline" ? "pipeline" : Number(v)) as DelayOrder, time: delay?.time ?? 1 } })}
            options={[
              { value: "none", label: "None" },
              { value: "1", label: "First order" },
              { value: "3", label: "Third order" },
              { value: "pipeline", label: "Pipeline" }
            ]}
          />
        </Field>
        {delay ? (
          <Field label="Delay time" htmlFor="e-delay-time">
            <Input id="e-delay-time" inputMode="decimal" defaultValue={String(delay.time)} onChange={(e) => Number(e.target.value) > 0 && onChange({ delay: { ...delay, time: Number(e.target.value) } })} />
          </Field>
        ) : null}
        <Button size="xs" variant="ghost" className="self-start" onClick={onRemove}>
          Remove
        </Button>
      </div>
    </Panel>
  );
}
