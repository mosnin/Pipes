import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {specification} from "./model";
import {checkId,pin,plain,resolve} from "./record";
import {replayLimit} from "./replay";
import {conditionValues} from "./solve";

const query=z.strictObject({
  show:z.enum(["summary","axes","declarations","rows","failures","window","witness","conditions","replay"]).default("summary"),
  spec:specification.optional(),value:z.number().optional(),expected:checkId.optional(),row:z.string().min(1).max(2200).optional(),
  compare:z.number().optional()
});

export async function inspectLimits(a:Assembly,options:unknown,offset=0,limit=6){
  const q=parse(query,options);
  const detail=["witness","conditions","replay"].includes(q.show);
  if(detail!==!!q.row)fail("Use a row ID only with witness, conditions or replay.");
  if(q.compare!==undefined&&q.show!=="replay")fail("Use compare only in a replay.");
  if(offset&&["summary","witness"].includes(q.show))fail("Use offset with a list.");
  const {result:r,declarations}=resolve(a,q.spec,q.value);
  const {source,expected,inherited}=await pin(a,r);
  if(q.expected&&q.expected!==expected)fail("The system or operating check changed. Read a new summary.");
  const meta={expected,show:q.show};
  const page=<T>(items:T[])=>{
    const end=offset+Math.min(limit,16);
    return {total:items.length,items:items.slice(offset,end),next:end<items.length?end:null};
  };
  const window=r.window,first=r.failures[0];
  const out=()=>{
    switch(q.show){
      case "summary":return {source,inherited,status:r.status,invariant:r.invariant,initial:r.initial,outputs:r.outputs,
        failed:r.failures.length,first,checks:r.rows.length,corners:r.work.corners,
        ...(window?{setting:window.path,value:window.x,possible:window.possible,lower:window.lo,upper:window.hi,proposal:window.chosen}:{}),
        euler:r.euler,step:r.step,method:r.method,timeUnit:r.timeUnit,scope:"Continuous declared box only. Check scheduling, integration and physical limits separately.",external_action_authorized:false};
      case "axes":return page(r.axes);
      case "declarations":return page(declarations);
      case "window":{
        if(!window)fail("Select one independent setting in the operating study.");
        const {path,x,lo,hi,lower,upper,contradictions,chosen,possible}=window;
        return {path,x,lo,hi,possible,chosen,...page([...lower.map(row=>({side:"lower",row})),...upper.map(row=>({side:"upper",row})),
          ...contradictions.map(row=>({side:"neither",row}))])};
      }
      case "rows":
      case "failures":return page(r.rows.filter(v=>q.show==="rows"||v.worst.margin.n<0n)
        .map(t=>({id:t.id,edge:t.edge,unit:t.unit,minimum:t.worst.margin,maximum:t.best.margin,corners:t.corners,lo:t.lo?.at,hi:t.hi?.at})));
      default:{
        const row=r.rows.find(v=>v.id===q.row)??fail("Choose a row returned by this check.");
        if(q.show==="conditions")return {row:row.id,...page(Object.entries(conditionValues(r,row)).map(([path,value])=>({path,value})))};
        if(q.show==="witness")return {row:row.id,unit:row.unit,edge:row.edge,worst:row.worst,best:row.best.margin,lo:row.lo,hi:row.hi,impossible:row.impossible};
        const {times,values,margin,extreme,first,drift,mismatch,agrees,expected}=replayLimit(a,r,row,q.compare);
        return {row:row.id,kind:"numerical",method:"rk4",margin,extreme,first,drift,mismatch,agrees,predicted:expected,
          ...page(times.map((elapsed,i)=>({elapsed,value:values[i]})))};
      }
    }
  };
  return plain({...meta,...out()});
}
