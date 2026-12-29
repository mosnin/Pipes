import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {indices,bit} from "./choose";
import {analyze,parameters} from "./model";
import {dispatchTests} from "./sample";
import {reference,pin,summary} from "./record";
import {verifyOptimum} from "./verify";
import {classify,investigate,measurements} from "./evidence";

const query=z.strictObject({
  diagnose:z.union([parameters,z.literal("dispatch")]),expected:reference.optional(),
  show:z.enum(["summary","tests","designs","pairs","pair","curve","classify","audit","file"]).default("summary"),
  pair:z.number().int().min(0).max(27).optional(),whole:z.boolean().optional(),
  observations:measurements.optional()
});
export async function inspectDiagnosis(a:Assembly,value:unknown,offset=0,limit=6){
  const opt=parse(query,value);
  const {diagnose,expected,show,observations}=opt;
  if(!expected&&(offset||show!=="summary"))fail("Send expected from the test plan summary.");
  if(offset&&!["tests","designs","pairs","pair","curve"].includes(show))fail("Use offset only with a list.");
  if((show==="pair")!==(opt.pair!==undefined)||(opt.whole!==undefined&&show!=="pair"))
    fail("Supply a pair number with pair. Use whole only for the full test menu.");
  if((show==="classify")!==(observations!==undefined))fail("Supply observations only for classification.");
  const r=analyze(a,diagnose==="dispatch"?dispatchTests():diagnose);
  const file=await pin(a,r);
  if(expected&&expected!==file.expected)fail("The test plan or the system has changed. Check the summary.");
  const {tests,designs,fees}=r.plan;
  const {choice,rows,curve}=r.study;
  const page=<T>(items:T[])=>{
    if(offset&&offset>=items.length)fail("Choose an offset within this list.");
    const end=offset+Math.min(limit,8);
    return {total:items.length,items:items.slice(offset,end),next:end<items.length?end:null};
  };
  const result=()=>{
    switch(show){
      case "summary":return {...summary(r),unit:r.time,scope:"Stock deviations. Faults and losses counted by station."};
      case "tests":return page(tests.map((t,i)=>({i,...t,selected:!!(choice.set&bit(i)),fee:fees[t.station]??0,
        inputUnit:r.units[t.input],readingUnit:r.units[t.reading]})));
      case "designs":return page(designs.map(({id,group},i)=>({i,id,group})));
      case "pairs":return page(rows.map(({a,b,seen,bound,available,maximum},i)=>({i,a:designs[a].id,b:designs[b].id,
        guaranteed:indices(seen).length,possible:indices(bound).length,
        allGuaranteed:indices(available).length,allPossible:indices(maximum).length})));
      case "pair":{
        const {actions,...header}=investigate(r,opt.pair!,opt.whole);
        return {...header,denominator:file.evidence.denominator,...page(actions.flatMap(s=>s.values.map(v=>({
          station:s.station,action:s.action,...v,id:tests[v.test].id,tolerance:tests[v.test].tolerance
        }))))};
      }
      case "curve":return page(curve.map(c=>({cost:c.cost,pairs:c.pairs,tests:indices(c.set)})));
      case "classify":return classify(r,observations);
      case "audit":verifyOptimum(r);return {checked:r.study.subsets,...summary(r)};
      case "file":{
        if(new TextEncoder().encode(JSON.stringify(file)).length>20000)
          fail("Download the plan in the studio or request smaller pages.");
        return {file};
      }
    }
  };
  return {expected:file.expected,external_action_authorized:false,...result()};
}
