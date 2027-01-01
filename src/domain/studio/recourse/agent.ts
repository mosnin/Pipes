import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { address, fail, recourseSchema } from "../format";
import { plain } from "../invariance/record";
import { decide, request } from "./decide";
import { choice, id, pin } from "./record";
import { information, search } from "./search";

const query=z.strictObject({
  show:z.enum(["summary","sets","signals","value","rules","reports","proof","tie","decide","file"]).default("summary"),
  plan:recourseSchema.optional(), inspect:choice.optional(), expected:id.optional(),
  packet:request.optional(), control:address.optional()
});

export async function inspectRecourse(a:Assembly,input:unknown,offset=0,limit=6) {
  const {plan,inspect,expected,show,packet,control}=parse(query,input);
  if (!!packet!==(show==="decide")) fail("Use a packet only with decide.");
  if (control!==undefined && show!=="rules") fail("Filter by control only with rules.");
  if (offset && ["summary","file","decide"].includes(show)) fail("Page a list of results.");
  if (!expected && (offset || ["rules","reports","decide","proof","tie"].includes(show)))
    fail("Use expected from the signal summary for this set.");
  const s=search(a,plan,inspect);
  const file=await pin(a,s);
  if (expected && expected!==file.expected) fail("The reviewed system, plan or selected signals changed.");
  if (control!==undefined && !s.controls.some(c=>c.path===control)) fail("Choose an installed control.");
  const {trial,solution:r,matrix:m,winner}=s;
  const page=<T>(items:T[])=>{
    const end=offset+Math.min(limit,16);
    return {total:items.length, items:items.slice(offset,end), next:end<items.length?end:null};
  };
  const run=()=>{
    switch (show) {
      case "summary": return {
        source:file.source, winner:winner?.key ?? null, minimum:winner?.total, savings:s.savings,
        selected:trial, alternatives:s.trials.length, horizon:s.plan.horizon, timeUnit:s.timeUnit,
        budget:s.plan.budget, euler:s.euler, step:s.step, terms:r.answer.dual.length, decimals:!!s.decimal,
        scope:"One shared report per signal, independent errors, continuous commands. No actuation."
      };
      case "sets": return page(s.trials);
      case "value": return page(information(s));
      case "signals": return page(s.channels);
      case "rules": {
        if (r.status!=="optimal") fail("No policy for this signal set.");
        const {x}=r.answer;
        return page(m.rules.flatMap((rule,i)=>!control||rule.path===control
          ? [{control:rule.path,key:rule.key,observes:rule.observes,exact:x[i],decimal:s.decimal?.values[i]}] : []));
      }
      case "reports": {
        if (r.status!=="optimal") fail("No policy for this signal set.");
        return {controls:s.controls.map(c=>c.path),fee:trial.fee,
          ...page(r.cells.map(({key,bins,cost,values})=>({key,bins,cost,values})))};
      }
      case "tie":
      case "proof": {
        if (show==="tie" && r.status!=="optimal") fail("No tie break for an empty region.");
        const tie=show==="tie" && r.status==="optimal";
        const answer=tie?r.secondary:r.answer;
        const objective=tie?m.mean:m.objective;
        const sparse=(a:typeof objective)=>Object.fromEntries(a.flatMap((q,i)=>q.n?[[m.columns[i],q]]:[]));
        return {status:answer.status, objective:sparse(objective),
          ...(answer.status==="optimal"?{cost:answer.cost}:{gap:answer.gap}),
          ...page(answer.dual.map(({row,multiplier})=>{
            const p=m.rows[row] ?? r.cap!;
            return {id:p.id,row,multiplier,a:sparse(p.a),b:p.b};
          }))};
      }
      case "decide": return {decision:decide(s,packet)};
      case "file": return {file};
    }
  };
  return plain({show,expected:file.expected,inspect:file.inspect,...run(),external_action_authorized:false});
}