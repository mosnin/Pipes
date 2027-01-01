import {invalid,type Plan} from "../plan";
import type {Impact} from "./impact";

/** Redacted synthetic fixture for Systems Pro. Never use these stand-in
 * identifiers as a grant, provider snapshot, credential or execution permit.
 * One unit per remaining task checks shared dependencies exactly once. */
export function connectionCase(plan:Plan,r:Impact,pathId:number){
  const p=r.routes.find(p=>p.id===pathId);
  if(!p?.steps.length)invalid("Choose a reachable path with remaining work.");
  const orgid="org_Fixture01",app="pipes";
  const key=new Map(plan.tasks.map((t,i)=>[t.id,"t"+(i+1)]));
  const slots=new Map(r.tools.map(({name},i)=>[name,"con_"+String(i+1).padStart(26,"0")]));
  const open=new Set(p.steps.map(t=>t.id));
  const nodes=Object.fromEntries(plan.tasks.filter(t=>open.has(t.id)).map(t=>[
    key.get(t.id)!,{
      requires:t.needs.filter(id=>open.has(id)).map(id=>key.get(id)!),
      uses:{tasks:1},...(t.toolkit?{connections:[slots.get(t.toolkit)!]}:{})
    }
  ]));
  const tools=p.tools;
  const toolkits=Object.fromEntries(tools.map(t=>[slots.get(t)!,t]));
  const context={app,orgid,toolkits,min_sequence:1};
  const model={schema:"systems.composition.v1",case:"synthetic_path_"+p.id,revision:1,
    limits:{tasks:p.steps.length},evidence:{},nodes,...(tools.length?{context}:{})};
  const connections=tools.flatMap(toolkit=>p.missing.includes(toolkit)?[]:[{
    id:slots.get(toolkit)!,toolkit,status:"active",createdAt:1,owner:"workspace",direct:false,manageable:false,
    name:"Fixture",ownerName:"Sample",grants:[{name:"Fabric1",grantee:{kind:"app",id:app}}]
  }]);
  const providers={schema:"systems.providers.v1",app,orgid,sequence:1,connections};
  return {schema:"fabric1.connection-case.v1",basis:"synthetic",external_action_authorized:false,
    path:p.id,model,...(tools.length?{providers}:{}),
    expected:{held:p.steps.filter(t=>t.cause).map(t=>key.get(t.id)!).sort(),tasks:p.steps.length}};
}
