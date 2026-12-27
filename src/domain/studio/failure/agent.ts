import { z } from "zod";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { analyzeFailure, riskSchema } from "./risk";

const schema=riskSchema.omit({offset:true,limit:true}).extend({
  section:z.enum(["summary","causes","cuts","gates","options","coverage","model"]).default("summary")
});

/** Keep large graphs and full formulas off the default tool response. The
 * caller can page one type of evidence at a time. */
export function inspectFailure(a:Assembly,path:string,input:unknown,offset=0,limit=12) {
  const checked=schema.safeParse(input??{});
  if(!checked.success) fail("Check risk section, budget, failed, working and mitigated inputs.");
  const {section,...options}=checked.data;
  const model=a.scopes.get(path)?.definition.faults;
  if(section==="model") return {path,model:model??null};
  const r=analyzeFailure(a,path,{...options,offset:section==="cuts"?offset:0,limit:section==="cuts"?limit:1});
  const summary={path,root:r.root,basis:r.basis,baseline:r.baseline,risk:r.risk,success:r.success,
    limit:r.limit,meets:r.meets,spent:r.spent};
  const take=<T>(rows:T[])=>({total:rows.length,items:rows.slice(offset,offset+limit),next:offset+limit<rows.length?offset+limit:undefined});
  switch (section) {
    case "cuts":return {...summary,total:r.cuts.total,items:r.cuts.rows,next:r.cuts.next};
    case "causes":return {...summary,...take([...r.causes].sort((x,y)=>y.removable-x.removable).map(c=>({
      key:c.key,name:c.name,p:c.current,fixed:c.fixed,importance:c.importance,removable:c.removable,
      uses:c.uses.length,locations:c.locations,...(c.applied ? {applied:true}:{}),action:c.action,benefit:c.benefit
    })))};
    case "gates":return {...summary,...take(r.tree.filter(n=>n.kind==="gate"))};
    case "options":{
      if(!r.plan) fail("Specify an additional mitigation budget.");
      return {...summary,complete:r.plan.complete,tested:r.plan.tested,...take(r.plan.frontier)};
    }
    case "coverage":return {...summary,...take([
      ...r.facts.omitted.map(k=>({omitted:k})),...r.facts.dormant.map(k=>({unused:k})),
      ...r.facts.included.map(k=>({included:k}))
    ])};
    default:return {...summary,causes:r.causes.length,shared:r.causes.filter(c=>!!c.shared).length,
      included:r.facts.included.length,omitted:r.facts.omitted.length,unused:r.facts.dormant.length,
      cuts:r.cuts.total,minimumAdditional:r.cuts.smallest<0?null:r.cuts.smallest,single:r.cuts.sizes.find(v=>v.size===1)?.count??"0",
      ...(r.plan?{tested:r.plan.tested,complete:r.plan.complete,best:r.plan.best}:{}),
      assumption:"Independent basic causes except explicit shared IDs. Static demand, no time or repair."};
  }
}
