import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { sameContent } from "../composition";
import { packingChanges, packingNetwork } from "../examples/packing";
import { address, fail } from "../format";
import { unitOf } from "../evaluate";
import { changeSpec, prepare, requestId, runComparison, sourceId } from "./model";
import { members } from "./orders";

const query = z.strictObject({
  show:z.enum(["settings","targets","quote","summary","parts","pairs","context","trace","case"]).default("summary"),
  spec:changeSpec.optional(), preset:z.literal("packing").optional(),
  expected:z.string().regex(/^fc[qs]_[0-9a-f]{64}$/).optional(),
  path:address.optional(), at:z.number().int().min(0).max(3071).optional()
});

export async function explainChange(a:Assembly,question:unknown,offset=0,limit=6) {
  const { show,spec,preset,expected,path,at } = parse(query,question);
  const page = <T>(items:T[],max=8) => {
    const end = offset+Math.min(max,limit);
    const data = { items:items.slice(offset,end), total:items.length, ...(end<items.length?{next:end}:{}) };
    if (JSON.stringify(data).length > 16000) fail("Select a smaller page on this model.");
    return data;
  };
  const source = await sourceId(a);
  const base = { source,external_action_authorized:false as const };
  if (show==="settings" || show==="targets") {
    if (expected && expected!==source) fail("The source changed. Inspect it again.");
    if (spec || preset || path || at!==undefined) fail("List settings or targets separately.");
    const paths = show==="settings" ? [...a.controls.keys()] : [...a.variables].filter(([,v])=>v.part.kind!=="cloud").map(([key])=>key);
    return {...base,...page(paths.sort().map(p=>({path:p,unit:unitOf(a,p),...(show==="settings"?{value:a.controls.get(p)}:{})})))};
  }
  if (!!spec === !!preset) fail("Provide exactly one of spec or preset.");
  if (preset && !sameContent(a.book,packingNetwork())) fail("Use the packing preset on the unmodified packing network.");
  if ((show==="case") !== (at!==undefined)) fail("Choose a case number only for case.");
  if ((show==="trace" || show==="context") && !path) fail("Select one changed setting or system by path.");
  if (path && !["parts","pairs","context","trace"].includes(show)) fail("Use path only for parts, pairs, trace or context.");
  const {plan,quote}=prepare(a,spec ?? packingChanges);
  const request = await requestId(source,quote.spec);
  if (expected && expected!==source && expected!==request) fail("This comparison changed. Run a new quote.");
  const ref = {...base,request};
  const { cases,calls,orders,work,limit:budget,runnable }=quote;
  if (show==="quote") return {...ref,cases,calls,orders,work,budget,runnable,...page(quote.changes)};
  const i=plan.rows.findIndex(r=>r.path===path);
  if (path && i<0) fail("The selected path does not contain a change.");
  if (at!==undefined && at>=cases) fail("Use a case number from this comparison.");
  const answer=runComparison(a,quote.spec);
  if(answer.status==="held") return {...ref,status:"held",reason:answer.reason,message:answer.message,
    evaluated:answer.count,cases,...(answer.case?{case:answer.case}:{}),...page(answer.active??[])};
  const {result,unit,history}=answer;
  const header = {...ref,status:"complete",unit,missed:answer.missed};
  if (show==="case") return {...header,at,...answer.cases[at!],...page(members(plan,at!))};
  if (show==="trace") {
    return {...header,unit:history.unit,path,timeUnit:a.book.time.unit,
      ...page(history.times.map((t,k)=>({t,baseline:history.baseline[k],changed:history.changed[k],effect:history.traces[i][k]})),16)};
  }
  if (show==="context") {
    return {...header,path,...page(plan.rows[i].edges.map(({before,after,weight})=>({
      before,after,weight,effect:answer.cases[after].value-answer.cases[before].value
    })),12)};
  }
  const parent=path??"";
  if (show==="pairs") return {...header,...page(result.pairs.filter(p=>p.parent===parent),4)};
  if (show==="parts") return {...header,...page(result.rows.filter(r=>r.parent===parent),6)};
  const children=result.rows.filter(r=>!r.parent).map(r=>({path:r.path,value:r.contribution,children:r.children}));
  return {...header,baseline:result.baseline,changed:result.changed,delta:result.delta,orders,cases,
    reconciliation:result.error,stability:answer.stability,...page(children)};
}
