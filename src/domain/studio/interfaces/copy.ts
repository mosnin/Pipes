import { z } from "zod";
import { assemble, type Assembly } from "../assemble";
import { here, isolate, sameContent } from "../composition";
import { fail, join, parentOf, unprefix, within, type Protocol } from "../format";
import { assess, checkSides, inspectSide, type Report } from "./model";
import { checkReads } from "./reads";
import { validateScenarios } from "../scenario";
import { pin, proposal } from "./record";

export type BoundaryCheck = {
  path: string; before: number; after: number; pairs: number; properties: number; reads: number;
};
export type Review = { changed: string[]; boundaries: BoundaryCheck[]; copy?: Assembly; reason?: string };

function commitments(p?: Protocol) {
  const guards = (p?.transitions ?? []).filter((e) => e.when?.length).map(({ from, on, when }) => ({ from, on, when }));
  const joins = (p?.sync ?? []).filter((s) => s.when?.length).map(({ id, when }) => ({ id, when }));
  return { guards, joins, rules:p?.rules ?? [], blocks:p?.blocks ?? [], rotation:p?.rotation, counter:p?.counter };
}
/** Copy only discrete event logic. Use the host instance tree, names, equations,
 * capacities, model parameters, settings and bound references unmodified. Never
 * replace a library definition globally or drop explicit blocks or rules. */
function transplant(source: Assembly, target: string, donor: string) {
  if (!target || !donor || within(target, donor) || within(donor, target)) {
    fail("Choose two separate installed subsystems.");
  }
  function tree(root: string) {
    return [...source.scopes.keys()].filter((k) => within(k, root)).map((path) => unprefix(path, root)).sort();
  }
  const offsets = tree(target);
  if (!sameContent(offsets, tree(donor))) fail("Match the relative positions before copying a protocol.");
  const delta = new Map<string, Protocol | undefined>();
  for (const path of offsets) {
    const to = path ? join(target,path) : target;
    const from = path ? join(donor,path) : donor;
    const left = here(source,to).definition.protocol, right = here(source,from).definition.protocol;
    if (sameContent(left ?? null,right ?? null)) continue;
    if (!sameContent(commitments(left),commitments(right))) {
      fail("Keep guards, rules, interlocks, counters and rotations unchanged at " + to + ".");
    }
    delta.set(to,right);
  }
  if (!delta.size) fail("Both positions already use the same protocol.");
  if (delta.size > 12) fail("Change up to twelve machine definitions at a time.");
  // Make all paths independent before replacing an interconnected group of
  // machines. No intermediate mix of incompatible definitions is evaluated.
  let a = source;
  for (const path of delta.keys()) a = assemble(isolate(a,path));
  const edited = structuredClone(a.book);
  const targets = new Set<string>();
  for (const [path, protocol] of delta) {
    const id = here(a,path).definition.id;
    if (targets.has(id) || [...a.scopes.values()].some((s) => s.path !== path && s.definition.id === id)) {
      fail("The edit would affect another installation.");
    }
    targets.add(id);
    const part = edited.definitions.find((d) => d.id === id)!;
    if (protocol) part.protocol = structuredClone(protocol);
    else delete part.protocol;
  }
  return { copy: assemble(edited), changed: [...delta.keys()] };
}

export function reviewCopy(source: Assembly, report: Report): Review {
  const boundaries: BoundaryCheck[] = [];
  let changed: string[] = [];
  try {
    if (report.request.relation !== "peer") fail("Check both directions in Peer mode before copying.");
    if (report.result.status !== "refines") fail("Resolve differences or incomplete checks before copying.");
    const start = report.request.reference;
    const edit = transplant(source, start, report.request.candidate);
    changed = edit.changed;
    validateScenarios(edit.copy);
    let work = 0;
    let installed: Report | undefined;
    for (let path = start; ; path = parentOf(path)) {
      const name = path || "the full system";
      const a = inspectSide(source,path,"boundary");
      const b = inspectSide(edit.copy,path,"boundary");
      work += a.graph.edges.length + b.graph.edges.length + a.graph.nodes.length + b.graph.nodes.length;
      if (work > 300000) fail("The parent checks exceed this review budget at " + name + ".");
      if (!b.graph.ok || !a.graph.ok) {
        fail("Check unreachable goals, deadlocks, progress and state limits at " + name + " in both versions.");
      }
      const pair = checkSides(a,b,{reference:path,candidate:path,relation:"peer",visibility:"boundary"});
      work += Math.ceil(pair.result.metrics.work / 20);
      if (work > 300000) fail("The parent checks exceed this review budget at " + name + ".");
      if (pair.result.status === "incomplete") fail("Incomplete comparison at " + name + " · " + pair.result.reason + ".");
      if (pair.result.status === "differs") fail("The installed context changes " + pair.result.failure.event + " at " + name + ".");
      if (path === start) installed = pair;
      boundaries.push({ path, reads:0, before:a.graph.nodes.length, after:b.graph.nodes.length, pairs:pair.result.pairs.length,
        properties:b.graph.findings.length });
      if (!path) break;
    }
    boundaries[0].reads = checkReads(source,installed!);
    return { boundaries, changed, copy: edit.copy };
  } catch (error) {
    return { boundaries, changed, reason: error instanceof Error ? error.message : "Could not check the installed protocol." };
  }
}

export async function propose(source: Assembly, input: z.output<typeof proposal>) {
  const { plan, expected } = proposal.parse(input);
  const report = assess(source,plan);
  if ((await pin(source,report))?.expected !== expected) return fail("Review this exact source and the two installed positions again.");
  const result = reviewCopy(source,report);
  return result.copy ?? fail(result.reason || "The protocol copy could not be checked.");
}
