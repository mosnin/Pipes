"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Action, Filter, InputGroup } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Add, ChevronRight } from "@/components/ui/icon";
import { Textarea } from "@/components/ui/input";
import { FUNCTIONS } from "@/domain/dynamics/expr";
import { POLARITIES, PORT_KINDS, type PortKind } from "@/domain/dynamics/types";
import { WIRE_KINDS } from "@/domain/systemgraph/ports";
import { formula, type Scope, type Wire } from "@/domain/studio/assemble";
import { fail, identifier, join, leaf, within, type Definition, type Link, type Part } from "@/domain/studio/format";
import { freeName, occurrences } from "@/domain/studio/composition";
import { editDefinition, type Edit } from "@/domain/studio/editing";
import { instanceLabel, Field, Head, Menu, toggleList } from "./controls";
import { terms, useStudio } from "./context";

const sections = ["Parts", "Connections", "Ports", "Definition"] as const;
type Section = typeof sections[number];
type Port = Definition["ports"][number];
type Save = (edits: () => Edit[], message: string) => void;
type Option = { value: string; label: string };
const names: Record<PortKind, string> = { info_in: "Input", info_out: "Output", inflow: "Receive material", outflow: "Supply material" };
const kinds: Record<Part["kind"], string> = {
  stock: "Accumulates incoming flows and loses outgoing flows.",
  flow: "Transfers a quantity between stocks or across a boundary.",
  constant: "A fixed value or an input supplied by a parent.",
  auxiliary: "A value computed from other parts, time or a lookup table.",
  cloud: "An external supply or destination with no internal state.",
  agent: "A rule that sets a variable or flow. Simulation calls no external tools.",
  system: "Another instance of a definition in this system. State stays independent."
};
const get = (v: FormData, name: string) => String(v.get(name) ?? "").trim();

function slug(name: string, ids: string[]) {
  const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 56);
  return stem ? freeName(identifier.safeParse(stem).success ? stem : stem + "_value", ids) : "";
}
function Name({ item, ids }: { item?: { name: string; id: string }; ids: string[] }) {
  const [name, set] = useState(item?.name ?? "");
  const [key, write] = useState(item?.id);
  return <div className="st-halves">
    <Field label="Name" name="name" value={name} onChange={(e) => set(e.target.value)} maxLength={120} required />
    <Field label="Identifier" name="id" value={key ?? slug(name, ids)} readOnly={!!item}
      onChange={(e) => write(e.target.value)} maxLength={64} pattern="[a-z][a-z0-9_]*" required />
  </div>;
}
function Note({ value }: { value?: string }) {
  return <InputGroup label="Description"><Textarea density="compact" name="note" rows={2} defaultValue={value} maxLength={1000} /></InputGroup>;
}
function options(scope: Scope, want: PortKind, mode: "bind" | "connect" | "initial" = "connect"): Option[] {
  const items: Option[] = [];
  for (const p of scope.definition.parts) {
    if (p.kind === "system") {
      if (mode !== "initial") for (const port of scope.children.get(p.id)!.ports) if (port.kind === want) {
        const value = p.id + "." + port.id;
        items.push({ value, label: p.name + " / " + port.name + " · " + value });
      }
    } else {
      const ok = mode === "initial" ? ["constant", "stock"].includes(p.kind) :
        want === "info_out" ? p.kind !== "cloud" :
        want === "info_in" ? (mode === "bind" ? ["constant", "auxiliary"] : ["flow", "auxiliary", "agent"]).includes(p.kind) :
        p.kind === "stock" || (mode === "connect" && p.kind === "cloud");
      if (ok) items.push({ value: p.id, label: p.name + " · " + p.id });
    }
  }
  return items;
}

function Buttons({ primary, remove, disabled }: { primary: string; remove?: () => void; disabled?: boolean }) {
  const [check, ask] = useState(false);
  return <div className="st-actions">
    <Action primary type="submit" disabled={disabled}>{primary}</Action>
    {remove && <Action danger onClick={() => check ? remove() : ask(true)}>{check ? "Confirm removal" : "Remove"}</Action>}
    {check && <Action onClick={() => ask(false)}>Cancel</Action>}
  </div>;
}
function Delay({ link }: { link?: Link }) {
  const { a } = useStudio();
  const [order, set] = useState(String(link?.delay?.order ?? 1));
  return <div className="st-halves">
    <Field label={"Delay (" + a.book.time.unit + ")"} name="time" type="number" min={0} defaultValue={link?.delay?.time ?? 0} />
    <Menu label="Delay model" value={order} choose={set}
      options={[{ label: "First order", value: "1" }, { label: "Third order", value: "3" }, { label: "Pipeline", value: "pipeline" }]} />
    <input type="hidden" name="order" value={order} />
  </div>;
}
function delay(v: FormData): Link["delay"] {
  const time = Number(get(v, "time")), order = get(v, "order");
  return time ? { time, order: order === "pipeline" ? order : order === "3" ? 3 : 1 } : undefined;
}
function numericTable(text: string) {
  if (!text) return;
  return text.split(/\r?\n/).filter((s) => s.trim()).map((s, i): [number, number] => {
    const row = s.trim().split(/[\s,]+/);
    if (row.length !== 2 || row.some((x) => !x || !Number.isFinite(Number(x)))) fail("Expected a pair of numbers on row " + (i + 1) + ".");
    return [Number(row[0]), Number(row[1])];
  });
}
function Expression({ part, kind }: { part?: Part; kind: Part["kind"] }) {
  const { scope } = useStudio();
  const init = kind === "stock";
  const [text, change] = useState(part && (formula(part) ?? (part.kind === "stock" ? part.initial : undefined)) || "");
  const sources = options(scope, "info_out", init ? "initial" : "connect").filter((opt) => opt.value !== part?.id);
  const label = init ? "Initial value" : kind === "agent" ? "Decision rule" : kind === "flow" ? "Rate equation" : "Equation";
  return <>
    <InputGroup label={label}><Textarea name="formula" density="compact" rows={2} required
      placeholder={init ? "0" : "Enter a number or an expression"} value={text} onChange={(e) => change(e.target.value)} /></InputGroup>
    <div className="st-actions">
      {!!sources.length && <Menu label="Insert reference" placeholder="Choose a part" options={sources} value=""
        choose={(id) => change(text.trimEnd() + (text ? " " : "") + id)} />}
      <details><summary>Functions</summary><p>{Object.keys(FUNCTIONS).join(", ")}</p>
        <p>Use +, −, *, /, ^, comparisons, time, dt and pi. Example <code>if(time &lt; 10, 0, 3)</code>.</p></details>
    </div>
    {kind === "auxiliary" && <details open={part?.kind === "auxiliary" && !!part.table}>
      <summary>Lookup table</summary>
      <InputGroup label="Input and output pairs" description="One pair per line in increasing input order. The equation supplies the lookup input.">
        <Textarea name="table" density="compact" rows={4} placeholder={"0, 0\n5, 2"} defaultValue={part?.kind === "auxiliary" ? part.table?.map((r) => r.join(", ")).join("\n") : ""} />
      </InputGroup>
    </details>}
  </>;
}

function EditPart({ part, save }: { part?: Part; save: Save }) {
  const { a, scope, library, enter, select } = useStudio();
  const { parts, links } = scope.definition;
  const [kind, set] = useState<Part["kind"]>(part?.kind ?? "constant");
  const [positive, limit] = useState(part && "nonNegative" in part && part.nonNegative ? "Nonnegative" : "Signed");
  const input = links.findIndex((l) => l.kind === "material" && l.to === part?.id);
  const output = links.findIndex((l) => l.kind === "material" && l.from === part?.id);
  const sources = options(scope, "outflow"), sinks = options(scope, "inflow");
  const [from, start] = useState(links[input]?.from ?? sources[0]?.value ?? "");
  const [to, end] = useState(links[output]?.to ?? sinks.find((x) => x.value !== from)?.value ?? "");
  const forbidden = new Set([...a.scopes.values()].filter((s) => within(scope.path, s.path)).map((x) => x.definition.id));
  const defs = a.book.definitions.filter((d) => !forbidden.has(d.id)).map((d) => ({ value: d.id, label: d.name + " · " + d.id }));
  const [ref, reuse] = useState(part?.kind === "system" ? part.ref : defs[0]?.value ?? "");
  const positiveOnly = positive === "Nonnegative";
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = new FormData(e.currentTarget);
    const name = get(v, "name"), id = get(v, "id");
    save(() => {
      if (!part && parts.some((p) => p.id === id)) fail("That identifier already exists within this system.");
      const base = { id, name, position: part?.position, note: get(v, "note") || undefined };
      const unit = get(v, "unit") || undefined, equation = get(v, "formula");
      const workflowId = get(v, "workflow"), nodeId = get(v, "node") || undefined;
      if (kind === "agent" && nodeId && !workflowId) fail("Supply a workflow ID for the node binding.");
      const nonNegative = positiveOnly || undefined;
      const value: Part =
        kind === "system" ? { ...base, kind, ref, settings: part?.kind === "system" ? part.settings : undefined } :
        kind === "cloud" ? { ...base, kind } :
        kind === "stock" ? { ...base, kind, unit, initial: equation, nonNegative } :
        kind === "flow" ? { ...base, kind, unit, equation, nonNegative } :
        kind === "auxiliary" ? { ...base, kind, unit, equation, table: numericTable(get(v, "table")) } :
        kind === "constant" ? { ...base, kind, unit, value: Number(get(v, "value")) } :
        { ...base, kind, unit, rule: equation, binding: workflowId ? { workflowId, nodeId } : undefined };
      const edits: Edit[] = [{ op: "part", value }];
      if (kind === "flow") {
        if (!from || !to) fail("Choose both material endpoints.");
        edits.push({ op: "link", index: input < 0 ? undefined : input, value: { ...links[input], kind: "material", from, to: id } });
        edits.push({ op: "link", index: output < 0 ? undefined : output, value: { ...links[output], kind: "material", from: id, to, delay: delay(v) } });
      }
      return edits;
    }, (part ? "Updated " : "Added ") + name);
  }
  return <form className="st-list" onSubmit={submit}>
    <div className="st-strip"><h3>{part ? "Edit " + terms[kind].toLowerCase() : "New part"}</h3>
      {part ? <SurfaceButton onClick={() => kind === "system" ? enter(join(scope.path, part.id)) : select(join(scope.path, part.id))}>
        {kind === "system" ? "Open" : "Inspect"}<ChevronRight /></SurfaceButton> : <SurfaceButton onClick={library}>Insert system<ChevronRight /></SurfaceButton>}
    </div>
    {!part && <Menu label="Part type" options={Object.entries(terms).map(([value, label]) => ({ value, label }))}
      value={kind} choose={(s) => set(s as Part["kind"])} help={kinds[kind]} />}
    {kind === "system" && (defs.length ?
      <Menu label="Definition" options={defs} value={ref} choose={reuse}
        help={part ? "Replacement definitions must satisfy every existing connection, setting and measurement." : "Use another definition already inside this model."} /> :
      <Action onClick={library}>Create or insert a system</Action>)}
    <Name item={part} ids={parts.map((p) => p.id)} />
    {kind !== "cloud" && kind !== "system" &&
      <Field label="Unit" name="unit" defaultValue={part && "unit" in part ? part.unit : undefined} maxLength={80}
        placeholder={kind === "flow" ? "item/" + a.book.time.unit : "item, kg, 1 or leave empty"} />}
    {kind === "constant" && <>
      <Field label="Value" name="value" type="number" defaultValue={part?.kind === "constant" ? part.value : 0} required />
      {part?.kind === "constant" && a.controls.get(join(scope.path, part.id)) !== part.value &&
        <p>This instance has an override or a connected input. The definition sets its default.</p>}
    </>}
    {kind === "flow" && <>
      <Menu label="From stock or source" options={sources} value={from} choose={start} />
      <Menu label="To stock or sink" options={sinks} value={to} choose={end} />
      {(!sources.length || !sinks.length) && <p>Add stock and a source or sink first, or expose material ports on a subsystem.</p>}
    </>}
    {["flow", "stock", "agent", "auxiliary"].includes(kind) && <Expression key={kind} part={part} kind={kind} />}
    {kind === "flow" && <Delay link={links[output]} />}
    {(kind === "flow" || kind === "stock") && <Menu label="Range" value={positive} choose={limit} options={["Signed", "Nonnegative"]} />}
    {kind === "agent" && <details open={part?.kind === "agent" && !!part.binding}><summary>Workflow reference</summary>
      <Field label="Workflow ID" name="workflow" defaultValue={part?.kind === "agent" ? part.binding?.workflowId : undefined} maxLength={120} />
      <Field label="Node ID" name="node" defaultValue={part?.kind === "agent" ? part.binding?.nodeId : undefined} maxLength={120} />
    </details>}
    <Note value={part?.note} />
    <Buttons primary={part ? "Apply changes" : "Create part"} disabled={(kind === "system" && !ref) || (kind === "flow" && (!from || !to))}
      remove={part && (() => save(() => [{ op: "remove", id: part.id }], "Removed " + part.name))} />
    {part && <small>Removal also removes local links, ports and checks on this part. Undo restores them.</small>}
  </form>;
}

function EditWire({ wire, save, part }: { wire?: Wire; save: Save; part: (id: string) => void }) {
  const { scope } = useStudio();
  const material = wire?.kind === "material";
  const sources = options(scope, "info_out"), targets = options(scope, "info_in");
  const [kind, type] = useState(wire?.kind ?? "information");
  const [from, start] = useState(wire?.from ?? sources[0]?.value ?? "");
  const [to, end] = useState(wire?.to ?? targets.find((t) => t.value !== from)?.value ?? "");
  const [polarity, sign] = useState<NonNullable<Link["polarity"]> | "Automatic">(wire?.polarity ?? "Automatic");
  const index = wire && !wire.implicit ? scope.wires.indexOf(wire) : undefined;
  const flow = material && scope.definition.parts.find((p) => p.kind === "flow" && (p.id === from || p.id === to));
  if (wire?.initial) return <div className="st-list">
    <h3>Initial value</h3><p>{to} reads {from} when the simulation starts.</p><Action onClick={() => part(to)}>Edit initial value</Action></div>;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save(() => [{ op: "link", index, value: { kind, from, to, label: get(data, "label") || undefined,
      polarity: polarity === "Automatic" ? undefined : polarity, delay: delay(data) } }], "Connected " + from + " to " + to);
  }
  return <form className="st-list" onSubmit={submit}>
    <h3>{wire ? "Edit connection" : "New connection"}</h3>
    {material ? <>
      <code>{from} → {to}</code>
      {flow && <Action onClick={() => part(flow.id)}>Edit flow endpoints</Action>}
    </> : <>
      <Menu label="Connection type" options={WIRE_KINDS.filter((k) => k !== "material")} value={kind} choose={(v) => type(v as Link["kind"])}
        help="For material transfers, add a flow in Parts." />
      <Menu label="Signal source" value={from} choose={start} options={sources} disabled={wire?.implicit} />
      <Menu label="Destination" value={to} choose={end} options={targets} disabled={wire?.implicit} />
      {to && !to.includes(".") && <p>Local signals affect the result when their destination equation reads the source.{" "}
        <SurfaceButton surface="studioPick" onClick={() => part(to)}>Edit equation</SurfaceButton></p>}
      {(!from || !to) && <p>Add a source and a computed variable, decision, flow or subsystem with an input port first.</p>}
      <Menu label="Polarity" value={polarity} choose={(v) => sign(v as typeof polarity)} options={["Automatic", ...POLARITIES]} />
    </>}
    <Field label="Label" name="label" defaultValue={wire?.label} maxLength={80} />
    {(!material || (flow && from === flow.id)) && <Delay link={wire} />}
    <Buttons primary={wire?.implicit ? "Set link properties" : wire ? "Apply changes" : "Connect"} disabled={!from || !to}
      remove={index !== undefined && !material ? () => save(() => [{ op: "unlink", index }], "Removed explicit connection") : undefined} />
    {!material && <small>References in equations appear automatically. Remove a reference in the equation to eliminate that dependency.</small>}
  </form>;
}

function EditPort({ port, save }: { port?: Port; save: Save }) {
  const { scope } = useStudio();
  const [kind, type] = useState<PortKind>(port?.kind ?? "info_out");
  const choices = options(scope, kind, "bind");
  const [binds, bind] = useState(port?.binds ?? choices[0]?.value ?? "");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = get(data, "name"), id = get(data, "id");
    save(() => {
      if (!port && scope.ports.some((p) => p.id === id)) fail("A port with this identifier already exists.");
      return [{ op: "port", value: { name, id, kind, binds, unit: get(data, "unit") || undefined } }];
    }, (port ? "Updated " : "Added ") + name);
  }
  return <form className="st-list" onSubmit={submit}>
    <h3>{port ? "Edit port" : "New port"}</h3>
    <Name item={port} ids={scope.ports.map((p) => p.id)} />
    <Menu label="Port type" value={kind} choose={(v) => { type(v as PortKind); bind(options(scope, v as PortKind, "bind")[0]?.value ?? ""); }}
      options={PORT_KINDS.map((value) => ({ value, label: names[value] }))} />
    <Menu label="Bind to" options={choices} value={binds} choose={bind} help={choices.length ?
      "The parent can connect here. You can also forward a matching port from a child." :
      "Add " + (kind === "info_out" ? "a variable" : kind === "info_in" ? "a parameter or variable" : "a stock") + " or a compatible child port first."} />
    <Field label="Unit" name="unit" maxLength={80} defaultValue={port?.unit} placeholder="Inherit from part" />
    <Buttons primary={port ? "Apply changes" : "Create port"} disabled={!binds}
      remove={port && (() => save(() => [{ op: "close", id: port.id }], "Closed " + port.name))} />
  </form>;
}
function Description({ save }: { save: Save }) {
  const { scope, change } = useStudio();
  return <form className="st-list" onSubmit={(e) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    save(() => [{ op: "describe", name: get(data, "name"), note: get(data, "note") }], "Updated definition");
  }}>
    <h3>System definition</h3>
    <Field label="Definition name" name="name" defaultValue={scope.definition.name} maxLength={120} required />
    <Note value={scope.definition.note} />
    <p>All instances share this definition. Each instance keeps its own label, settings and internal state.</p>
    <div className="st-actions"><Action type="submit" primary>Apply changes</Action>
      <Action onClick={() => change("Source")}>Edit JSON</Action></div>
  </form>;
}

function Row({ label, detail, active, choose, children }: {
  label: string; detail: string; active: boolean; choose: () => void; children?: ReactNode;
}) {
  return <SurfaceButton surface="studioRow" aria-pressed={active} onClick={choose}>
    <span className="st-clip">{label}<small className="st-clip">{detail}</small></span>
    {children}<ChevronRight />
  </SurfaceButton>;
}

export function Build() {
  const { a, scope, selected, change, update, enter, save: snapshot } = useStudio();
  const [tab, toggle] = useState<Section>(selected.wire ? "Connections" : "Parts");
  const [key, show] = useState(selected.wire ?? (scope.path !== selected.path ? leaf(selected.path) : ""));
  const [local, policy] = useState("All instances");
  const [reset, refresh] = useState(0);
  const [q, filter] = useState("");
  const d = scope.definition;
  const uses = occurrences(a, d.id);
  function pick(section: Section, id = "") {
    if (section !== tab) filter("");
    toggle(section); show(id); refresh((n) => n + 1);
    requestAnimationFrame(() => {
      const form = document.querySelector(".st-form-side");
      if (form && (form.getBoundingClientRect().top < 0 || form.getBoundingClientRect().top > innerHeight * .56)) {
        form.scrollIntoView({ block: "start" });
      }
    });
  }
  const save: Save = (edits, message) => {
    if (update(() => editDefinition(a, scope.path, edits(), local === "This instance"), message)) {
      pick(tab); policy("All instances"); filter("");
      requestAnimationFrame(() => document.querySelector(".st-building")?.scrollTo(0, 0));
    }
  };
  const text = q.toLowerCase().trim();
  const has = (...strings: (string | undefined)[]) => strings.join(" ").toLowerCase().includes(text);
  const part = d.parts.find((p) => p.id === key);
  const wire = scope.wires.find((w) => w.id === key);
  const port = d.ports.find((p) => p.id === key);
  const count = tab === "Parts" ? d.parts.length : tab === "Connections" ? scope.wires.length : tab === "Ports" ? d.ports.length : uses.length;
  return <div className="st-scroll st-building">
    <Head title={"Build · " + scope.name} detail={d.name + " · " + d.id + " · " + uses.length + (uses.length === 1 ? " instance" : " instances")}>
      <Action onClick={() => snapshot(scope.path)}>{scope.path ? "Save component" : "Save version"}</Action>
      <Action onClick={() => change("Schematic")}>Schematic</Action>
      <Action onClick={() => change("States")}>State machines</Action>
      <Action onClick={() => change("Map")}>Back to map</Action>
    </Head>
    {toggleList(sections, tab, (t) => pick(t), "Definition editor")}
    <div className="st-two" data-editing>
      <div className="st-block st-builder-list">
        <div className="st-strip">
          <h3>{count} {tab === "Definition" ? (count === 1 ? "instance" : "instances") : count === 1 ? tab.slice(0, -1).toLowerCase() : tab.toLowerCase()}</h3>
          {tab !== "Definition" && <Action onClick={() => pick(tab)}><Add />New {tab.slice(0, -1).toLowerCase()}</Action>}
        </div>
        {count > 5 && <Filter label={"Search " + tab.toLowerCase()} value={q} change={filter} />}
        {tab === "Definition" && uses.filter((s) => has(s.path, s.name)).map((s) =>
          <Row key={s.path} label={s.name} detail={instanceLabel(s)} active={s.path === scope.path} choose={() => enter(s.path)} />)}
        {tab === "Parts" && d.parts.map((p) => {
          const label = p.kind === "constant" ? String(p.value) : p.kind === "stock" ? "Starts at " + p.initial :
            p.kind === "system" ? p.ref : formula(p);
          return has(p.id, p.name, label, terms[p.kind]) && <Row key={p.id} active={key === p.id} choose={() => pick(tab, p.id)}
            label={p.name} detail={[p.id, label, "unit" in p ? p.unit : undefined].filter(Boolean).join(" · ")}><small>{terms[p.kind]}</small></Row>;
        })}
        {tab === "Connections" && scope.wires.filter((w) => has(w.from, w.to, w.label, w.kind)).map((w) =>
          <Row key={w.id} active={key === w.id} choose={() => pick(tab, w.id)}
            label={w.from + " → " + w.to} detail={[w.label, w.polarity, w.delay && w.delay.time + " " + a.book.time.unit, w.kind, w.implicit && "Inferred"].filter(Boolean).join(" · ")} />)}
        {tab === "Ports" && d.ports.filter((p) => has(p.name, p.binds, p.id, p.kind)).map((p) =>
          <Row key={p.id} active={p.id === key} choose={() => pick(tab, p.id)} label={p.name} detail={p.id + " · " + p.binds}><small>{names[p.kind]}</small></Row>)}
        {!count && <p>{tab === "Parts" ? "Start with a parameter, a stock or an existing subsystem." :
          tab === "Ports" ? "Expose a part or forward an internal port to the next level." :
          "Add flows to move quantities and equations to share signals. Use explicit connections for ports, signs and delays."}</p>}
        {!!count && !!text && <p className="st-no-matches">No matching entries.</p>}
      </div>
      <aside key={reset} className="st-block st-form-side st-list">
        {uses.length > 1 && <Menu label="Apply edits to" value={local} choose={policy} options={["All instances", "This instance"]}
          help={local === "All instances" ? "Edits affect " + uses.length + " instances of this definition." : "This creates an independent definition."} />}
        {tab === "Parts" ? <EditPart part={part} save={save} /> :
          tab === "Connections" ? <EditWire wire={wire} save={save} part={(id) => pick("Parts", id)} /> :
          tab === "Ports" ? <EditPort port={port} save={save} /> : <Description save={save} />}
      </aside>
    </div>
  </div>;
}
