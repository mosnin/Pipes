import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {analyze} from "@/domain/studio/equivalence/model";
import {pin,restore,witness} from "@/domain/studio/equivalence/record";
import {observe} from "@/domain/studio/equivalence/trace";
import type {Answer,Query,Ready} from "./types";

export async function execute(book:Book,q:Query):Promise<Ready>{
  const a=assemble(book);
  const {result:r,file}=q.kind==="compare"?await (async()=>{
    const result=analyze(a,q.plan);
    return {result,file:await pin(a,result)};
  })():await restore(a,q.kind==="open"?q.text:JSON.stringify(q.file));
  const first=file.report.results.find(c=>c.witness!==null);
  const input=q.kind==="inspect"?q.input:first?.input??0;
  const reading=q.kind==="inspect"?q.reading:first?.reading??0;
  const cause=witness(r,input,reading);
  const links=r.sheets[input].rows;
  const address=({left,right}:{left:number;right:number})=>({left:r.left[left],right:r.right[right]});
  const channel=r.problem.readings[reading];
  return {file,input,reading,unit:r.unit,left:r.left.length,right:r.right.length,
    modes:r.modes.map(m=>({id:m.id,name:m.name,next:m.next,minimum:String(m.minimum)})),
    sources:r.problem.sources.map(address),readings:r.problem.readings.map(address),cause,
    columns:links.map(({mode,parent,changes,order,vector})=>({mode,parent,changes,order,
      gap:String(vector[r.left.length+channel.right].minus(vector[channel.left]))})),
    timed:observe(r,r.sheets,input,reading,q.kind==="inspect"?q.durations:undefined)};
}
export const receive=async({data}:{data:{book:Book;query:Query}})=>{
  let answer:Answer;
  try{answer={data:await execute(data.book,data.query)};}
  catch(e){answer={issue:e instanceof Error?e.message:"Could not compare the two designs."};}
  self.postMessage(answer);
};
