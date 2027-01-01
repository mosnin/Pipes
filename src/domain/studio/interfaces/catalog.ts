import type { Assembly } from "../assemble";
import { parentOf } from "../format";
import { checkSides, inspectSide, occurrences, type Report, type Request } from "./model";
import { pathTo } from "./compare";

export function choices(a: Assembly, at: string) {
  const options = occurrences(a);
  const reference = options.find((o) => at && o.path === at) ?? options.find((o) => o.path) ?? options[0];
  if (!reference) return;
  const candidate = options.find((o) => o.path !== reference.path && o.path && parentOf(o.path) === parentOf(reference.path))
    ?? options.find((o) => o.path !== reference.path) ?? reference;
  return { reference: reference.path, candidate: candidate.path, relation: "peer", visibility: "boundary" } satisfies Request;
}

export function summary(report: Report) {
  const {result} = report;
  const failure = result.status === "differs" ? result.failure : undefined;
  return {
    ...report.request,
    status:result.status,
    reason:result.status === "incomplete" ? result.reason : undefined,
    event:failure?.event,
    cause:failure?.cause,
    prefix:failure ? pathTo(result,failure.pair).events.length : undefined,
    pairs:result.pairs.length,
    states:report.after.graph.nodes.length,
    rulesPassed:report.after.graph.ok,
  };
}

export type Match = ReturnType<typeof summary>;
export type Alternative = { path:string; name:string; match?: Match; issue?: string };
export type Catalog = { rows:Alternative[]; total:number; offset:number };

// A page is deliberately small. Do not conflate positions that use the same
// definition. The workspace can contain many independent instances of a design.
export function alternatives(a:Assembly, base: Report, offset = 0): Catalog {
  const {reference} = base.request;
  const list = occurrences(a).filter((o) => o.path && o.path!==reference && parentOf(o.path)===parentOf(reference));
  const rows:Alternative[]=[];
  let work = 0;
  for (const {path,name} of list.slice(offset,offset+8)) {
    const row:Alternative = {path,name};
    rows.push(row);
    try {
      if (path === base.request.candidate) {
        row.match = summary(base);
        continue;
      }
      const right = inspectSide(a,path,base.request.visibility);
      const report = checkSides(base.before,right,{...base.request,candidate:path});
      work += report.result.metrics.work + right.graph.edges.length + right.graph.nodes.length;
      row.match = summary(report);
    } catch (e) {
      row.issue=e instanceof Error?e.message:"Check this position separately.";
    }
    if (work > 1500000) break;
  }
  return {rows, total:list.length, offset};
}
