import { digraph, type Digraph } from "@/domain/graph";
import { toDiagram, type Diagram, type SgGraph } from "@/domain/systemgraph";

/**
 * An S2 wiring diagram read as a plain directed graph: one node per box
 * (`box:<k>`), plus `outer:in` and `outer:out` for the diagram's boundary, and
 * one arc per wire. Parallel wires stay parallel. This is how every algorithm
 * in `src/domain/graph` runs on a system's inside.
 */
export function diagramDigraph(d: Diagram): Digraph {
  const ids = ["outer:in", ...d.boxes.map((_, k) => `box:${k}`), "outer:out"];
  const arcs: Array<{ id: string; from: string; to: string }> = [];
  d.inputs.forEach((wires, k) => {
    for (const [port, s] of Object.entries(wires).sort(([a], [b]) => a.localeCompare(b))) {
      arcs.push({ id: `box:${k}.${port}`, from: "outer" in s ? "outer:in" : `box:${s.box}`, to: `box:${k}` });
    }
  });
  for (const [port, t] of Object.entries(d.outputs).sort(([a], [b]) => a.localeCompare(b))) arcs.push({ id: `outer.${port}`, from: `box:${t.box}`, to: "outer:out" });
  return digraph(ids, arcs);
}

/** One level of an S3 system graph read the same way: boxes in node order. */
export function sgDigraph(g: SgGraph): Digraph {
  return diagramDigraph(toDiagram(g));
}
