import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {pin,propose,restore,type File} from "@/domain/studio/stability/record";
import {analyze,type Analysis,type Plan} from "@/domain/studio/stability/solve";
import {replay,defaultShock,type Disturbance,type Trace} from "@/domain/studio/stability/trace";

export type Query=
  |{kind:"solve";plan?:Plan;pulse?:Disturbance}
  |{kind:"restore";text:string}
  |{kind:"save";file:File};
export type Ready={file:File;result:Analysis;trace?:Trace;other?:Trace;label?:string;warning?:string};
export type Answer={kind:"ready";data:Ready}|{kind:"save";book:Book}|{kind:"issue";message:string};
const reply=(answer:Answer)=>self.postMessage(answer);
export const receive = async({data}:{data:{book:Book;query:Query}})=>{
  try{
    const a=assemble(data.book),q=data.query;
    if(q.kind==="save")return reply({kind:"save",book:(await propose(a,q.file)).book});
    const opened=q.kind==="restore"?await restore(a,q.text):undefined;
    const result=opened?.report??analyze(a,q.kind==="solve"?q.plan:undefined);
    const out:Ready={result,file:opened?.file??await pin(a,result)};
    try{
      const pulse=q.kind==="solve"&&q.pulse?q.pulse:defaultShock(a,result);
      out.trace=replay(a,result,pulse);
      const group=result.groups.find(g=>g.ids.length<result.ids.length&&
        pulse.pulses.every(p=>g.ids.some(i=>result.coordinates[i].path===p.input)));
      const whole=result.tree[0];
      const compare=result.ids.length<whole.ids.length?whole:group;
      if(compare){
        out.other=replay(a,{...result,ids:compare.ids},pulse);
        out.label=compare===whole?"Full system":compare.name+" alone";
      }
    }catch(e){out.warning=e instanceof Error?e.message:"Cannot plot the disturbance.";}
    reply({kind:"ready",data:out});
  }catch(e){reply({kind:"issue",message:e instanceof Error?e.message:"Could not calculate stability."});}
};
