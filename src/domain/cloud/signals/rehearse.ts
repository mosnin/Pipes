import {commandSchema,advanceClock,type Project} from "../runtime";
import type {Plan} from "../plan";
import {applyCommand} from "../transaction";
import {response} from "../records";
import {groups} from "./protocol";
import {compareReceipt,seal,type SignalPass} from "./pass";
import {executePass} from "./execute-pass";
import schema from "./claim-schema.json";

// Exercise the real guard, leases, local rules and receipts on an isolated
// project copy. Neither credentials nor a network adapter enter this path.
export async function rehearse(project:Project,plan:Plan,pass:SignalPass,options:{
  loss?:boolean;lagMs?:number;clock?:number;reading?:"lower"|"middle"|"upper"
}={}){
  const shadow=structuredClone(project);
  const file=await seal({...pass,environment:"sample"});
  let at=options.clock??pass.issuedAt,dropped=false;
  const actor={type:"agent" as const,id:"sample-"+pass.role};
  const stamps=new Set<string>();
  const replies=new Map<string,unknown>();
  const report=await executePass(file,{
    now:()=>at,costMicros:Math.min(1000,...pass.tasks.map(t=>t.cap)),
    session:{
      tools:async()=>[{name:"work_project",inputSchema:schema}],
      call:async(_,input)=>{
        const {project:id,key,...cmd}=input;
        if(id!==shadow.id||typeof key!=="string")throw Error("wrong_project");
        if(replies.has(key))return replies.get(key);
        const c={plan,actor,at};
        const change=applyCommand(shadow,commandSchema.parse(cmd),c,advanceClock(shadow,c));
        const value={structuredContent:response(shadow,plan,change,at)};
        replies.set(key,value);
        if(options.loss&&!dropped&&cmd.op==="report"){
          dropped=true;throw new TypeError("simulated_lost_ack");
        }
        return value;
      }
    },
    save:async key=>{
      if(stamps.has(key))throw Error("duplicate");
      stamps.add(key);
      if(options.lagMs)at+=options.lagMs;
    },
    read:async q=>{
      const {ticket,unit,lo,hi}=q;
      const value=options.reading==="lower"?lo:options.reading==="upper"?hi:lo/2+hi/2;
      return {ticket,unit,record:"r2.simulated",value,atMs:at};
    }
  });
  const g=groups(plan).find(group=>group.review.id===pass.review)!;
  return {comparison:compareReceipt(g,shadow,report,true),receipts:stamps.size};
}
