import { GRAPH_VERSION, type Port, type SystemGraph } from "@/domain/dynamics/types";
import { normalizeGraph } from "@/domain/dynamics/normalize";
import { assemble, type Assembly } from "./assemble";
import { freeName } from "./composition";
import { EDITION, BOUNDS, fail, join, type Book, type Definition } from "./format";
import { project } from "./projection";

/** Import a copy. The source model and its original annotations remain in
 * the model library. Like the numerical backend, children use the root clock. */
export function fromDynamics(input: unknown, label = "Imported model", note?: string): Book {
  const result = normalizeGraph(input);
  if (!result.ok) fail(result.problems.slice(0, 5).join(" "));
  const root = result.graph;
  const definitions: Definition[] = [];
  const taken = new Set<string>();
  function visit(graph: SystemGraph, base: string, name: string, ports: Port[], description?: string) {
    const id = freeName(base, taken);
    taken.add(id);
    const def: Definition = {
      id, name, note: description?.slice(0, 1000) || undefined, ports, parts: [], links: [], measures: [],
      annotations: graph.annotations.length ? graph.annotations : undefined
    };
    definitions.push(def);
    for (const node of graph.nodes) {
      if (node.kind !== "system") def.parts.push(node);
      else {
        if (!node.graph) fail("Add a definition to " + node.name + " before importing it.");
        const ref = visit(node.graph, node.id, node.name, node.ports, node.note);
        def.parts.push({ id: node.id, name: node.name, note: node.note, kind: "system", ref, position: node.position });
      }
    }
    for (const edge of graph.edges) def.links.push({
      from: edge.fromPort ? join(edge.from, edge.fromPort) : edge.from,
      to: edge.toPort ? join(edge.to, edge.toPort) : edge.to,
      kind: edge.kind, polarity: edge.polarity, delay: edge.delay
    });
    return id;
  }
  const id = visit(root, "model", label, [], note);
  return assemble({ format: EDITION, root: id, definitions, time: root.time, method: root.method, seed: root.seed }).book;
}

export function decode(text: string) {
  if (new TextEncoder().encode(text).length > 2_000_000) fail("Choose a JSON document up to 2 MB.");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { fail("Invalid JSON. Check quotes, brackets and trailing commas."); }
  if (parsed && typeof parsed === "object" && "version" in parsed && parsed.version === GRAPH_VERSION)
    return fromDynamics(parsed);
  return assemble(parsed).book;
}

// The label alphabet excludes Mermaid syntax, HTML and directive markers.
// IDs are synthetic. Never pass arbitrary source to a diagram renderer.
function clean(s: string) {
  return s.replace(/[^\p{L}\p{N} .,:_+()\/-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 88) || "Part";
}
export function diagram(a: Assembly, path = "", levels = BOUNDS.depth + 1): string {
  const scope = a.scopes.get(path) ?? fail("Unknown system.");
  const layer = project(a, scope, levels, BOUNDS.parts);
  return layerDiagram(a,layer);
}

export function layerDiagram(a: Assembly, layer: ReturnType<typeof project>): string {
  const {scope}=layer;
  const lines = ["flowchart LR"];
  const visible = new Set(layer.marks.map((n) => n.path));
  const nodes = new Map<string, string>();
  let seq = 0;
  function group(here: typeof scope, gap: string) {
    const id = "g" + seq++;
    lines.push(gap + "subgraph " + id + ' ["' + clean(here.name) + '"]');
    for (const p of here.definition.parts) {
      const key = join(here.path, p.id);
      if (p.kind === "system" && !visible.has(key)) group(here.children.get(p.id)!, gap + "  ");
      else {
        const node = "n" + seq++;
        const alias=a.sharing?.members.get(key);
        const [start, end] = alias ? ["(",")"] : p.kind === "stock" ? ["[", "]"] : p.kind === "system" ? ["[[", "]]"] :
          p.kind === "flow" ? ["{", "}"] : ["(", ")"];
        lines.push(gap + "  " + node + start + '"' + clean(p.name+(alias?" · shared at "+alias.owner:"")) + '"' + end);
        nodes.set(key, node);
      }
    }
    lines.push(gap + "end");
  }
  group(scope, "");
  for (const { from, to, wires } of layer.traces) {
    for (const w of wires) {
      const edge = w.kind === "material" ? "==>" : w.delay ? "-.->" : "-->";
      const label = [w.label || w.kind, w.polarity, w.delay && w.delay.time + " " + a.book.time.unit].filter(Boolean).join(" ");
      lines.push("  " + nodes.get(from) + " " + edge + '|"' + clean(label) + '"| ' + nodes.get(to));
    }
  }
  return lines.join("\n") + "\n";
}

export function inventory(a: Assembly) {
  return [...a.scopes.values()].map((s) => ({
    path: s.path, definition: s.definition.id, name: s.name, ports: s.ports, localLinks: s.wires.length,
    children: [...s.children.values()].map((c) => c.path), measures: s.definition.measures.length
  }));
}
