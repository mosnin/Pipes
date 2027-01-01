import {z} from "zod";
import {inspectDiagnosis} from "../diagnosis/agent";
import {inspectResponse} from "../equivalence/agent";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {assess} from "./assess";
import {build,problemSchema} from "./model";
import {eligible,pin,plain,reference} from "./record";
import {challenge,simulate} from "./trace";

const query=problemSchema.extend({
  show:z.enum(["summary","tree","regimes","matrix","witness","energy","edges","floor","response","samples","file"]).default("summary"),
  expected:reference.optional(),trace:challenge.optional(),step:z.number().int().min(0).max(2304).optional()
});
export async function inspectSwitching(a:Assembly,input:unknown,offset=0,limit=6){
  if(input&&typeof input==="object"&&Object.hasOwn(input,"diagnose"))return inspectDiagnosis(a,input,offset,limit);
  if(input&&typeof input==="object"&&Object.hasOwn(input,"compare"))return inspectResponse(a,input,offset,limit);
  const {show,expected,plan,scope,trace,step}=parse(query,input);
  if(!expected&&(offset||!["summary","file"].includes(show)))fail("Use expected from the switching summary.");
  if(offset&&["summary","file","witness","floor"].includes(show))fail("Use offset only on a list.");
  if(trace&&show!=="response"&&show!=="samples")fail("Choose response or samples for a disturbance.");
  if((step!==undefined)!==(show==="samples"))fail("Use a step only with samples.");
  const r=assess(a,{plan,scope}),file=await pin(a,r);
  if(expected&&file.expected!==expected)fail("The system or switching plan changed.");
  const {modes,states,energy,floor,witness}=r;
  const path=(i:number)=>modes[i].id;
  const page=<T>(items:T[],cap=8)=>{
    const end=offset+Math.min(cap,limit);
    return {total:items.length,items:items.slice(offset,end),next:end<items.length?end:null};
  };
  const detail=()=>{
    switch(show){
      case "summary":return {source:file.source,scope,result:r.outcome,states:states.length,regimes:modes.length,
        edges:r.edges,unit:r.unit,fixed:modes.filter(k=>k.verdict!=="decaying").map(k=>k.id),
        growingFactorAbove:witness?.bound.lower,cycles:r.checked,limited:r.limited,origin:r.commonOrigin,
        floor:floor&&{hold:floor.hold,ticks:floor.ticks,tight:floor.tight},proposal:eligible(a,r),
        meaning:"Differences under identical regime choices without resets. A floor applies only after increasing every shorter hold."};
      case "tree":return page(r.names);
      case "regimes":return page(modes.map(({verdict,counts},i)=>({...r.plan.modes[i],verdict,
        decaying:counts.decaying,axis:counts.axis,growing:counts.growing})),4);
      case "matrix":return page(modes.flatMap(({id,matrix,offset},k)=>matrix.map((row,i)=>({regime:id,
        target:states[i].path,unit:states[i].unit,index:i,constant:offset[i],ref:k,nonzero:row.flatMap((q,j)=>q.n?[[j,q]]:[])}))),4);
      case "witness":{
        if(!witness)fail("No certified growing cycle in this check.");
        const {schedule,bound}=witness;
        return {scaleBits:r.scaleBits,cycle:schedule.map(t=>({id:path(t.mode),duration:t.duration})),bound};
      }
      case "floor":{
        if(!floor)fail("No separate verified floor. Check the summary.");
        return {ticks:floor.ticks,hold:floor.hold,tight:floor.tight,failed:floor.failed?.hold,
          plan:floor.plan,instruction:"Request a new summary with this plan. Review the root before saving."};
      }
      case "energy":{
        if(!energy)fail("No decay proof for this plan.");
        return {kind:energy.kind,scaleBits:r.scaleBits,...page(modes.map(({id},i)=>{
          const j=energy.kind==="common"?0:i;
          return {id,form:energy.forms[j].map(row=>row.map(q=>q.lo)),positive:energy.base[j],decrease:energy.decrease[i]};
        }),1)};
      }
      case "edges":{
        const pairs=r.plan.modes.flatMap(k=>k.next.map(id=>({from:k.id,to:id,hold:k.hold})));
        return {scaleBits:r.scaleBits,...page(pairs.map((row,i)=>({...row,pivots:energy?.switches[i]})),3)};
      }
      case "response":
      case "samples":{
        const t=simulate(build(a,{plan:r.plan,scope}),r,trace);
        const last=t.curve.times.length-1;
        if(step!==undefined&&step>last)fail("Choose a step between 0 and "+last+".");
        return {input:t.input,amplitude:t.amplitude,repeats:t.repeats,steps:last,perHold:t.subdivisions,
          cycle:t.curve.schedule.map(t=>({id:path(t.mode),duration:t.duration})),growingFactorAbove:t.bound?.lower,
          time:t.curve.times[step??last],guardTime:t.guard?.times[step??last],
          ...page(states.map(({path,unit},i)=>({path,unit,value:t.curve.rows[step??last][i],guard:t.guard?.rows[step??last][i],
            ...(step===undefined?{peak:t.curve.peak[i],guardPeak:t.guard?.peak[i]}:{})})))};
      }
      case "file":return {file};
    }
  };
  return plain({show,expected:file.expected,...detail(),external_action_authorized:false});
}
