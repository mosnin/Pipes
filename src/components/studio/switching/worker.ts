import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {assess,type Report} from "@/domain/studio/switching/assess";
import {build,type Problem} from "@/domain/studio/switching/model";
import {eligible,pin,propose,restore,type File} from "@/domain/studio/switching/record";
import {simulate,type Challenge,type Trace} from "@/domain/studio/switching/trace";

export type Query=
  |{kind:"solve";problem?:Problem;trace?:Challenge}
  |{kind:"restore";text:string}
  |{kind:"save";file:File};
export type Ready={result:Report;file:File;trace?:Trace;canSave:boolean;warning?:string};
export type Answer={kind:"ready";data:Ready}|{kind:"save";book:Book}|{kind:"issue";message:string};
const reply=(answer:Answer)=>self.postMessage(answer);
export const receive = async({data}:{data:{book:Book;query:Query}})=>{
  try{
    const a=assemble(data.book),q=data.query;
    if(q.kind==="save")return reply({kind:"save",book:(await propose(a,q.file)).book});
    const replay=q.kind==="restore"?await restore(a,q.text):undefined;
    const result=replay?.result??assess(a,q.kind==="solve"?q.problem:undefined);
    const out:Ready={result,file:replay?.file??await pin(a,result),canSave:eligible(a,result)};
    try{
      const m=build(a,{plan:result.plan,scope:result.scope});
      out.trace=simulate(m,result,q.kind==="solve"?q.trace:undefined);
    }catch(e){out.warning=e instanceof Error?e.message:"Cannot plot this cycle.";}
    reply({kind:"ready",data:out});
  }catch(e){reply({kind:"issue",message:e instanceof Error?e.message:"Cannot check this handoff policy."});}
};
