import {z} from "zod";
import {BOUNDS, fail} from "../format";
import {checkWitnesses, minimizeCauses, type Event} from "./minimize";
import type { Study } from "./study";

const rank = z.number().int().min(0).max(BOUNDS.links - 1);
const event = z.strictObject({
  name:z.string().trim().min(1).max(96).regex(/^[^\p{C}]+$/u),
  cost:z.number().int().min(1).max(1_000_000).default(1),
  wires:z.array(rank).min(1).max(BOUNDS.links)
});
export const modes = ["source","definition","system","custom"] as const;
export type Mode = typeof modes[number];
export const assumptions = z.strictObject({
  mode:z.enum(modes).default("source"),
  events:z.array(event).max(192).default([]),
  excluded:z.array(rank).max(BOUNDS.parts).default([]),
  probes:z.number().int().min(2).max(4096).default(4096)
});
export type Causes = z.input<typeof assumptions>;

export function groupCauses(r: Study, mode: Exclude<Mode,"custom">) {
  const groups = new Map<string, Event>();
  for (const {from, rank} of r.lines) {
    const item = r.index.items[from];
    // Always use the source in the selected direction, after resolving
    // withdrawals and excluding environment-only influences.
    const name = mode === "definition" ? item.key : mode === "system" ?
      r.index.items[item.parent].path || "(root)" : item.path;
    const e = groups.get(name) ?? {name,cost:1,wires:[]};
    e.wires.push(rank);
    groups.set(name,e);
  }
  return [...groups.values()];
}

export function analyzeCauses(r: Study, input: Causes) {
  const parsed = assumptions.safeParse(input);
  if (!parsed.success) fail("Check the cause names, wire ranks, integer costs and probe limit.");
  const options = parsed.data;
  const {mode, probes} = options;
  if (mode !== "custom" && options.events.length) fail("Use custom mode to define overlapping causes.");
  const groups = mode === "custom" ? options.events : groupCauses(r,mode);
  if (new Set(groups.map(e => e.name)).size !== groups.length) fail("Give each event a distinct name.");
  if (groups.reduce((n,e) => n + e.wires.length,0) > BOUNDS.links * 4) fail("Assign up to 19,200 wire memberships.");
  const excluded = new Set(options.excluded);
  if (excluded.size !== options.excluded.length || options.excluded.some(i => !groups[i]))
    fail("Exclude distinct causes listed for this route.");
  const events = groups.map(({name,cost,wires},i) => {
    if (new Set(wires).size !== wires.length || wires.some(k => !r.byRank.has(k)))
      fail("Assign distinct wires inside this boundary and direction to each cause.");
    return {name,cost,wires:excluded.has(i)?[]:wires.filter(k => !r.omit.has(k))};
  });
  const model = {size:r.index.items.length, starts:r.starts, ends:r.ends, edges:r.edges, events};
  const result = minimizeCauses(model,probes);
  if (!checkWitnesses(model,result)) fail("The independent disconnection or loading check failed.");
  const chosen = new Set(result.selected);
  const touched = new Set(events.flatMap(e => e.wires));
  const hits = new Map<number,number[]>();
  events.forEach((e,i) => {
    for (const k of e.wires) {
      const list = hits.get(k) ?? [];
      list.push(i);
      hits.set(k,list);
    }
  });
  const used = events.map(() => 0);
  for (const {weight,path} of result.charges) {
    for (const i of new Set(path.flatMap(k => hits.get(k) ?? []))) used[i] += weight;
  }
  const summary = {
    mode, status:result.status, proof:result.proof, lower:result.lower, upper:result.upper,
    disjoint:r.count, eligible:events.filter(e => e.wires.length).length, excluded:excluded.size, total:groups.length,
    affected:result.removed.length, chosen:chosen.size, covered:touched.size, uncovered:r.edges.length - touched.size,
    survivor:result.survivor.length, charges:result.charges.length, packed:result.charges.reduce((n,c) => n+c.weight,0),
    probes:result.probes, budget:result.budget, branches:result.branches
  };
  return {r, options, groups, excluded, events, result, chosen, used, hits, summary};
}
export type CauseStudy = ReturnType<typeof analyzeCauses>;
