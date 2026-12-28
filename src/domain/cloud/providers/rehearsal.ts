import {planOf} from "@/domain/cloud/plan";
import {commandSchema,finalize,startProject,transition,type Change,type Identity} from "@/domain/cloud/runtime";
import {checkpoint,defaults,initialize,WIDTH,type Metrics,type Sample} from "@/domain/cloud/metrics";
import type {Observation,Stage} from "@/domain/cloud/providers/check";
import {decision} from "@/domain/cloud/providers/guard-metrics";

export type Exercise={stage:Stage;blocked:number;reason:"missing"|"unverified";fallback:boolean};
export const original:Exercise={stage:"begin",blocked:8,reason:"missing",fallback:false};
export const count=40;
export const threshold=10;
const start=Date.UTC(2026,0,1,9);
export type Session={state:Metrics;number:number;history:{number:number;spec:Exercise}[]};
const person:Identity={id:"reviewer",type:"user"};
const worker:Identity={id:"publisher",type:"agent"};

function samplePlan(fallback:boolean){
  return planOf({name:"Release check",goal:"Rehearse shared access across independent projects.",tasks:[
    {id:"review",title:"Approve delivery",kind:"approval",costMicros:0},
    {id:"deliver",title:"Send release",toolkit:"gmail",needs:["review"],effect:"external",durationMs:5000},
    ...(fallback?[{id:"archive",title:"Record locally",durationMs:100}]:[])
  ]});
}

/** A local clock exercises the project engine. No external packet is issued,
 * no elapsed time is inferred, and only the counters enter the sample view. */
export function exercise(session:Session,spec:Exercise):Session {
  if(!Number.isInteger(spec.blocked)||spec.blocked<0||spec.blocked>count)throw Error("Choose a valid number of projects.");
  const state=structuredClone(session.state);
  const number=session.number+1,base=start+(number-1)*WIDTH;
  const plan=samplePlan(spec.fallback&&spec.stage==="claim");
  const samples:Sample[]=[];
  for(let i=0;i<count;i++){
    const version="sample";
    let at=base+1000+i*5000;
    const p=startProject({id:"sample-"+i,version,input:""},{actor:person,at,plan});
    function run(actor:Identity,cmd:unknown,stage?:Stage){
      at+=200;
      const held=stage===spec.stage&&i<spec.blocked;
      const sample:Observation={workspace:"sample",version,at,result:held&&spec.reason==="unverified"?"unknown":"checked",
        usable:held?[]:["gmail"]};
      const changes:Change[]=[];
      const change=transition(p,commandSchema.parse(cmd),{actor,plan,at,providers:{sample}},changes);
      changes.push(change);
      finalize(p,plan,changes,at);
      const guard=decision(changes);
      samples.push({at,channel:actor.type==="user"?"workspace":"mcp",elapsed:0,outcome:"ok",replayed:false,...(guard?{guard}:{})});
      return change;
    }
    run(person,{op:"decide",taskId:"review",approve:true,result:"Sample approval"});
    const claim=run(worker,{op:"claim",toolkits:["gmail"]},"claim");
    if(claim.type!=="claimed"||claim.taskId!=="deliver")continue;
    const task={taskId:"deliver",attempt:1};
    if(run(worker,{op:"begin",...task},"begin").type!=="begun")continue;
    run(worker,{op:"renew",...task},"renew");
  }
  checkpoint(state,samples,base+WIDTH-1);
  checkpoint(state,[],base+WIDTH);
  return {state,number,history:[{number,spec},...session.history].slice(0,state.closed.length)};
}

export function rehearsal():Session{
  const state:Metrics={...initialize(),epoch:"sample",since:start,policy:{...defaults,enabled:true,guardPercent:threshold}};
  const baseline=exercise({state,number:0,history:[]},{...original,blocked:0});
  return exercise(baseline,original);
}
