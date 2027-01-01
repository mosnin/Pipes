"use client";

import type { SnapshotNode } from "@/domain/runs/types";
import type { Link, PathReview, Walk } from "@/domain/simulation/paths";
import type { Trace } from "@/domain/simulation";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { SectionLabel, Quiet } from "./editor-ui";

export function PathInspector({ review, nodes, pipes, trace, choose, show, selection, focus, readOnly }: {
  review: PathReview; readOnly?: boolean; nodes: SnapshotNode[]; pipes: Link[]; trace?: Trace;
  choose: (walk?: Walk) => void; show: (id: string) => void; selection?: string; focus?: (id: string) => void;
}) {
  const names = new Map(nodes.map((n) => [n.id, n.title]));
  const positions = new Map(pipes.map((p, i) => [p.id, i + 1]));
  const name = (id: string) => names.get(id) || id;
  // The first pipe used to construct an example can be shared by every
  // route. Name each choice by the first distinct branch people can follow.
  const branches = new Map<string, Set<string>>();
  const counts = new Map<string, number>();
  for (const route of review.examples) {
    for (const id of new Set(route.pipes)) counts.set(id, (counts.get(id) ?? 0) + 1);
    route.pipes.forEach((id, i) => {
      const step = route.nodes[i];
      if (!branches.has(step)) branches.set(step, new Set());
      branches.get(step)!.add(id);
    });
  }
  const desc = (walk: Walk) => {
    const split = walk.pipes.findIndex((id, i) => counts.get(id) === 1 && branches.get(walk.nodes[i])!.size > 1);
    const n = split < 0 ? walk.pipes.indexOf(walk.through) : split;
    return positions.get(walk.pipes[n]) + ". " + name(walk.nodes[n]) + " → " + name(walk.nodes[n + 1]);
  };
  function findings(label: string, ids: string[]) {
    return ids.length > 0 && <div className="grid gap-1">
      <span className="t-caption text-ink-2">{label} ({ids.length})</span>
      {ids.slice(0, 6).map((id) => <SurfaceButton type="button" surface="row" key={id}
        title={name(id)} onClick={() => show(id)}><span className="truncate">{name(id)}</span></SurfaceButton>)}
    </div>;
  }
  return <div className="grid min-w-0 gap-3">
    <SectionLabel>Route coverage</SectionLabel>
    <p className="t-caption text-ink-2">{review.covered} of {review.available} reachable pipes in {review.examples.length} {review.examples.length === 1 ? "example" : "examples"}.</p>
    {review.examples.length > 0 && !readOnly && <Select size="sm" className="min-w-0" menuClassName="max-w-[min(90vw,26rem)]" aria-label="Example route" value={selection ?? ""}
      options={[{ value: "", label: "Default route" }, ...review.examples.map((r) => ({ value: r.through, label: desc(r) }))]}
      onValueChange={(id) => choose(review.examples.find((walk) => walk.through === id))} />}
    {trace?.reason && <p role="status" className="t-caption text-critical-text">{trace.reason}</p>}
    <Quiet>Examples follow the graph. They skip live conditions, tools and approvals.</Quiet>
    {review.loops.length > 0 && <Quiet>{review.loops.length} {review.loops.length === 1 ? "cycle group" : "cycle groups"}, {review.loops.filter((g) => !g.canExit).length} without an exit.</Quiet>}
    {review.invalid.length > 0 && <Quiet>{review.invalid.length} pipes have missing endpoints.</Quiet>}
    {review.missing.length > 0 && <div className="grid gap-1">
      <Quiet>{review.missing.length} reachable pipes are outside the example set.</Quiet>
      {focus && <SurfaceButton type="button" surface="secondary" onClick={() => focus(review.missing[0])}>Try the next pipe</SurfaceButton>}
    </div>}
    {trace && trace.steps.length > 0 && <div>
      <SectionLabel>Steps on this route</SectionLabel>
      <ol>{trace.steps.map((step) => <li key={step.step}>
        <SurfaceButton surface="row" type="button" onClick={() => show(step.nodeId)} title={name(step.nodeId)}>
          <small className="min-w-4 shrink-0 text-right tabular-nums">{step.step}</small>
          <span className="truncate">{name(step.nodeId)}</span>
        </SurfaceButton>
      </li>)}</ol>
    </div>}
    {findings("No path to an end step", review.trapped)}
    {findings("Action reachable without approval", review.exposed)}
    {findings("Unreachable from start", review.unreachable)}
  </div>;
}
