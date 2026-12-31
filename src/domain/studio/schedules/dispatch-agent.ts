import { z } from "zod";
import { page } from "../agent";
import { fail, type Book } from "../format";
import { nestedPolicy } from "./nested";
import type { StudyRecord } from "../release";
import { blockers, follow, retained } from "./authority";
import { dispatch, dispatchAt } from "./dispatch";
import { dispatchProof } from "./dispatch-proof";
import { reportingSchema, boundsPacket } from "./reporting/model";
import { reportingStudy } from "./reporting/study";
import { boundsWitness } from "./reporting/solve";
import { reportingBook } from "./reporting/component";
import { reportingDraft } from "./reporting/draft";
import { reportingMetrics } from "./reporting/metrics";
import { reportingProof } from "./reporting/proof";
import { walk } from "./strategy";

const turns=z.array(z.number().int().min(1).max(12)).max(6);
const nested=z.strictObject({order:z.number().int().min(0).max(63),mode:z.enum(["observe","preserve","direct"])});
const assignment = z.strictObject({control:turns,both:z.boolean().optional(),nested:nested.optional()});
export const dispatchWrite = assignment.extend({
  reporting: z.record(z.string(), z.unknown()).optional().describe("Reviewed delay terms, outside turns and expected ID from inspect_experiment.")
});
export const dispatchQuery=assignment.partial().extend({
  outside:turns.optional(),path:z.array(z.number().int().min(0).max(3)).max(6).default([]),
  show:z.enum(["frontier","states","witnesses","orders","options","proof","project","reports"]).default("frontier"),
  reporting: reportingSchema.extend({
    output: z.enum(["histories", "delays", "assignments", "frontier", "rules", "system", "packet", "witness", "proof", "draft", "metrics"]).optional()
  }).optional()
}).refine(q => q.show === "reports" ? !q.nested && !q.path.length : !q.reporting,
  "Use reporting settings only with reports and omit nested and path.");

export async function dispatchReview(record:StudyRecord,q:z.output<typeof dispatchQuery>,candidate?:number,offset?:number,limit=4,book?:Book) {
  if(q.both && candidate!==undefined)fail("Choose one controller or both.");
  const target=q.both?"both":candidate??record.selected;
  const d=dispatch(record.study,target,q);
  if (q.show === "reports") {
    const { output = "histories", ...pricing } = q.reporting ?? {};
    const report = reportingStudy(d, pricing);
    const header = { study: record.id, status: "hold", externalActionAuthorized: false, output };
    if (output === "metrics") return { ...header, metrics: reportingMetrics(d, report) };
    if (output === "draft") {
      const { draft, receipt } = await reportingDraft(record, d, report);
      return { ...header, draft, receipt };
    }
    if (output === "system") return { ...header, system: reportingBook(report, record.id) };
    if (output === "packet") return { ...header, packet: boundsPacket(report.table) };
    if (output === "witness") return { ...header, witness: boundsWitness(report.result) };
    if (output === "proof") return { ...header, lean: reportingProof(d.game, report) };
    const take = <T,>(rows: T[]) => page(rows, offset, limit);
    const window = output === "delays" ? take(report.delays)
      : output === "assignments" ? take(report.options)
      : output === "frontier" ? take(report.frontier)
      : output === "rules" ? take(report.result.rules)
      : take(report.rows);
    return { ...header, summary: report.summary, ...window };
  }
  const {game,plan,root,machine,control}=d;
  const here=dispatchAt(d,q.path);
  const current=machine && walk(machine,q.path);
  const common={
    study:record.id,ids:d.ids,streams:d.streams,fixed:game.fixed,slots:game.slots,orders:game.outcomes.length,
    paired:d.paired,verified:d.verified,overlap:d.exposure,unknown:game.outcomes.filter(k=>k==="unknown").length,
    passing:game.outcomes.filter(k=>k==="pass").length,control,outside:d.outside,
    minimum:plan.minimum??null,optimistic:plan.optimistic??null,
    status:root.status,kept:root.kept,possible:root.possible,
    ...(machine?{states:machine.states.length,choices:machine.choices,prefixes:machine.prefixes,
      ...(root.owner?{draft:{study:record.id,...(q.both?{}:{candidate:target}),
        dispatch:{control,...(q.both?{both:true}:{})}}}:{})}:{}),
    here:{...here,state:current?.id},show:q.show
  };
  if(q.nested) {
    if(!book || target==="both" || q.path.length || q.show!=="frontier")
      fail("Use one design and a retained order without a path or other dispatch view.");
    const result=nestedPolicy({book,data:record.study,candidate:target,study:record.id,control,nested:q.nested});
    return {study:record.id,candidate:target,control,mode:result.mode,review:result.verdict,
      ...(result.book?{draft:{study:record.id,candidate:target,dispatch:{control,nested:q.nested}}}:{})};
  }
  if(q.show==="proof")return {...common,lean:dispatchProof(d)};
  if(q.show==="states")return {...common,...page(machine?.states??[],offset,limit)};
  if(q.show==="orders"||q.show==="witnesses") {
    const node=follow(root,q.path);
    const indexes=q.show==="orders"?retained(node):blockers(node);
    return {...common,...page(indexes.sort((a,b)=>a-b).map(index=>({index,status:game.outcomes[index]})),offset,limit)};
  }
  return {...common,...page(q.show==="options"?plan.options:plan.frontier,offset,limit)};
}
