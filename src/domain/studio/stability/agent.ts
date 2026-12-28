import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {plain} from "../invariance/record";
import {state} from "./linear";
import {pin,eligible,reference} from "./record";
import {analyze,planSchema} from "./solve";
import {replay} from "./trace";

const query=z.strictObject({
  show:z.enum(["summary","tree","subsets","matrix","proof","range","response","samples","file"]).default("summary"),
  plan:planSchema.optional(),expected:reference.optional(),
  step:z.number().int().min(0).max(240).optional(),
  trace:z.strictObject({
    duration:z.number().positive(),
    pulses:z.array(z.strictObject({input:z.string().min(1).max(2400),amplitude:z.number()})).min(1).max(16)
  }).optional()
});
export async function inspectStability(a:Assembly,input:unknown,offset=0,limit=6){
  const {show,plan,expected,step,trace}=parse(query,input);
  if(!expected&&(offset||!["summary","file"].includes(show)))fail("Use expected from the stability summary for this plan.");
  if(offset&&["summary","file"].includes(show))fail("Page a list of results.");
  if(trace&&show!=="response"&&show!=="samples")fail("Choose response or samples for a trace.");
  if((step!==undefined)!==(show==="samples"))fail("Give a step from 0 to 240 only with samples.");
  const s=analyze(a,plan),file=await pin(a,s);
  if(expected&&expected!==file.expected)fail("The system or stability plan changed.");
  const {ids,selected,range,tree,coordinates}=s;
  const {growing,axis,decaying}=selected;
  const page=<T>(rows:T[],count=Math.min(12,limit))=>{
    const end=offset+count;
    return {total:rows.length,items:rows.slice(offset,end),next:end<rows.length?end:null};
  };
  const views=()=>{
    switch(show){
      case "summary":return {source:file.source,scope:s.plan.scope,states:ids.length,unit:s.unit,
        result:state(selected),growing,axis,decaying,groups:selected.blocks.length,scopes:tree.length,
        complete:s.exhaustive,minimal:s.subsets.filter(q=>q.minimal).length,
        setting:s.setting,decayRanges:range?.bands.filter(r=>!r.growing).length,roots:range?.roots.length,
        whole:state(tree[0]),proposal:eligible(s),equilibrium:s.fixed.kind,
        meaning:"Affine deviations at fixed settings. Omitted states held steady. Growth counts include multiplicity."};
      case "tree":return page(tree.map(({ids,...rest})=>({...rest,states:ids.length})));
      case "subsets":return {complete:s.exhaustive,...page(s.subsets)};
      case "matrix":return page(ids.map(i=>({id:i,...coordinates[i],row:ids.flatMap(j=>
        s.matrix[i][j].n?[[j,s.matrix[i][j]]]:[]),wholeOffset:s.offset[i],wholeEquilibrium:s.fixed.x?.[i]})),Math.min(4,limit));
      case "proof":return page(selected.blocks,1);
      case "range":{
        if(!range)fail("Set plan.sweep to a path and two limits.");
        const {lower,upper,roots,bands,obstructed}=range;
        return {lower,upper,obstructed,excludes:"Every root is excluded from strict decay.",
          ...page(bands.map(({left,right,...row})=>({...row,lower:left<0?{included:lower}:roots[left],
            upper:right===roots.length?{included:upper}:roots[right]})))};
      }
      case "response":
      case "samples":{
        const {steps,dt,gap,residual,series,pulse,coarseWarning}=replay(a,s,trace);
        const time=step===undefined?undefined:pulse.duration*step/240;
        return {steps,dt,gap,residual,coarseWarning,time,duration:pulse.duration,...page(series.map(({id,values,...v})=>({
          id,path:coordinates[id].path,unit:coordinates[id].unit,...(step===undefined?v:{deviation:values[step]})})))};
      }
      case "file":return {file};
    }
  };
  return plain({show,expected:file.expected,...views(),external_action_authorized:false});
}
