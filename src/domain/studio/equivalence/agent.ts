import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {analyze,request} from "./model";
import {pin,reference,witness} from "./record";
import {observe} from "./trace";

const query=z.strictObject({
  compare:request,expected:reference.optional(),
  show:z.enum(["summary","cells","witness","timed","samples","columns","file"]).default("summary"),
  input:z.number().int().min(0).max(7).optional(),
  reading:z.number().int().min(0).max(15).optional(),
  regime:z.number().int().min(0).max(7).optional(),
  durations:z.array(z.number().positive().max(1e6)).min(1).max(32).optional()
});
export async function inspectResponse(a:Assembly,value:unknown,offset=0,limit=6){
  const opt=parse(query,value);
  const {compare,expected,show,input=0,reading=0,durations,regime}=opt;
  if(!expected&&(offset||show!=="summary"))fail("Send expected from the response summary.");
  if(offset&&!["cells","samples","columns","witness"].includes(show))fail("Use offset with a list.");
  if(regime!==undefined&&show!=="witness")fail("Use regime only for a fixed witness.");
  if(durations&&show!=="timed"&&show!=="samples")fail("Use durations for a timed check.");
  if((opt.input!==undefined||opt.reading!==undefined)&&["summary","file","cells"].includes(show))
    fail("Supply input and reading only for a selected pair.");
  if(show==="columns"&&opt.reading!==undefined)fail("Choose an input for the column list.");
  const r=analyze(a,compare),file=await pin(a,r);
  if(expected&&expected!==file.expected)fail("The source or response comparison changed.");
  if(!r.sheets[input]?.results[reading])fail("Choose an input and reading in the comparison.");
  const page=<T>(items:T[])=>{
    if(offset>=items.length&&offset)fail("The page is outside the result.");
    const end=offset+Math.min(12,limit);
    return {total:items.length,items:items.slice(offset,end),next:end<items.length?end:null};
  };
  const details=()=>{
    switch(show){
      case "summary":{
        const {verdict,total,different,onlyAfterSwitch,results}=file.report;
        const first=results.find(q=>q.witness!==null);
        return {source:file.source,verdict,total,different,onlyAfterSwitch,timeUnit:r.unit,
          first:first?[first.input,first.reading,first.changes]:null,regimes:r.modes.map(m=>m.id),
          states:[r.left.length,r.right.length],scope:"Stock deviations only. Matched schedules, no resets."};
      }
      case "cells":return page(file.report.results);
      case "witness":{
        const w=witness(r,input,reading,regime);
        if(!w){
          if(offset)fail("No witness to page.");
          return {match:true};
        }
        const {visits,...result}=w;
        return {match:false,...result,...page(visits)};
      }
      case "columns":return {ranks:r.sheets[input].ranks,...page(r.sheets[input].links)};
      case "file":{
        if(new TextEncoder().encode(JSON.stringify(file)).length>20_000)
          fail("Use cells and columns for this proof, or download the review in System studio.");
        return {file};
      }
      default:{
        const {trace,issue}=observe(r,r.sheets,input,reading,durations);
        if(!trace)fail(issue);
        const {samples,...status}=trace;
        return show==="samples"?page(samples):{...status,samples:samples.length};
      }
    }
  };
  return {...details(),expected:file.expected,external_action_authorized:false as const};
}
