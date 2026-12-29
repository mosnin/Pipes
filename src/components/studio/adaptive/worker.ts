import {assemble} from "@/domain/studio/assemble";
import type {Adaptive,Book} from "@/domain/studio/format";
import {declared} from "@/domain/studio/invariance/declarations";
import {prepare,standardDesign} from "@/domain/studio/adaptive/partition";
import {optimize,type Policy} from "@/domain/studio/adaptive/search";
import {pin,propose,restore,type File} from "@/domain/studio/adaptive/record";
import {duration,type Sweep,type Duration} from "@/domain/studio/adaptive/duration";
import {challenge,type ReplayInput,type Trace} from "@/domain/studio/adaptive/replay";

export type Query={kind:"check";design?:Adaptive}|{kind:"restore";text:string}|{kind:"draft";file:File}|
  {kind:"sweep";file:File;grid:Sweep}|{kind:"compare";file:File;options:ReplayInput};
export type Ready={file:File;policy:Policy;grid?:Sweep;duration?:Duration;options?:ReplayInput;trace?:Trace};
export type Answer={kind:"ready";data:Ready}|{kind:"draft";book:Book}|{kind:"issue";message:string};
const reply=(value:Answer)=>self.postMessage(value);
export const receive = async({data}:{data:{book:Book;query:Query}})=>{
  const {query,book}=data;
  try{
    const a=assemble(book);
    if(query.kind==="draft")return reply({kind:"draft",book:(await propose(a,query.file)).book});
    if(query.kind==="restore")return reply({kind:"ready",data:await restore(a,query.text)});
    if(query.kind==="check"&&!declared(a))throw Error("Declare stock limits, input ranges and a shared setting to begin.");
    const design=query.kind==="check"?query.design??a.book.adaptive??standardDesign(a):query.file.design;
    const spec=query.kind==="check"?undefined:query.file.spec;
    const study=prepare(a,design,spec),policy=optimize(study),file=await pin(a,policy,spec);
    if(query.kind!=="check"&&file.expected!==query.file.expected)throw Error("Check this system version again.");
    const data:Ready={file,policy};
    if(query.kind==="sweep"){
      data.grid=query.grid;
      data.duration=duration(study,query.grid);
    }
    if(query.kind==="compare"){
      data.options=query.options;
      data.trace=challenge(a,study,policy,query.options);
    }
    reply({kind:"ready",data});
  }catch(error){reply({kind:"issue",message:error instanceof Error?error.message:"Could not check this measurement policy."});}
};
