import { composeSystems,type Hierarchy,type Wiring } from "@/domain/cloud/hierarchy";
import { planOf,type Plan,type TaskInput } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/records";

export const exampleTools=["gmail","googledrive","slack"];

/** Stand-in catalog and typed activities, never messages or OAuth calls. */
export function deliveryNetwork(register:(plan:Plan,origin?:{hierarchy:Hierarchy;sources:string[]})=>Version) {
  const make=(name:string,goal:string,tasks:TaskInput[])=>register(planOf({name,goal,
    tasks:tasks.map(t=>({costMicros:4200,durationMs:24000,failureRate:0,...t}))}));
  function join(name:string,goal:string,parts:Record<string,[Version,string?]>,links:Wiring["links"]) {
    const wiring={parts:Object.entries(parts).map(([id,[v,label]])=>({id,version:v.id,label})),links};
    const {plan,hierarchy,sources}=composeSystems({name,goal,wiring},Object.values(parts).map(([v])=>v));
    return register(plan,{hierarchy,sources});
  }
  const channels=[
    {id:"direct",from:"googledrive",to:"gmail",source:"Find approved release notes",target:"Email the requester"},
    {id:"support",from:"gmail",to:"slack",source:"Read the support thread",target:"Brief the support team"},
    {id:"internal",from:"googledrive",to:"slack",source:"Check the launch brief",target:"Post to the launch channel"}
  ];
  const routes=make("Release channels","Select the requested channel. Require permission for exactly that destination.",[
    {id:"channel",title:"Choose the requested channel",role:"Coordinator",routes:channels.map(c=>c.id)},
    ...channels.flatMap(({id,from,to,source,target}):TaskInput[]=>[
      {id:id+"Read",title:source,role:"Researcher",toolkit:from,needs:["channel"],when:{task:"channel",route:id}},
      {id:id+"Approve",title:"Approve "+id+" delivery",kind:"approval",role:"Release manager",needs:[id+"Read"],costMicros:0},
      {id:id+"Send",title:target,role:"Publisher",effect:"external",toolkit:to,needs:[id+"Approve",id+"Read"],
        instructions:"Simulated delivery only. Record a test reference without contacting any recipient."}
    ]),
    {id:"receipt",title:"Collect the delivery receipt",kind:"merge",needs:channels.map(c=>c.id+"Send"),merge:channels.map(c=>c.id+"Send")}
  ]);
  const check=make("Receipt review","Check a simulated delivery reference and note any mismatch.",[
    {id:"review",title:"Verify the receipt",role:"Auditor"}
  ]);
  const delivery=join("Verified delivery","Compare the receipt against the request and the selected audience.",{
    channels:[routes],request:[check,"Request match"],audience:[check,"Audience match"]
  },[{from:"channels",to:"request",mode:"results"},{from:"channels",to:"audience",mode:"results"}]);
  const log=make("Delivery log","Close the local register only after both checks.",[
    {id:"close",title:"Close the register",role:"Archivist"}
  ]);
  const archive=make("Local archive","Keep a local copy of the request even during a connection outage.",[
    {id:"copy",title:"Archive the original request",role:"Archivist"}
  ]);
  return join("Release desk","Follow the requested channel from source to sign-off, delivery and independent checks.",{
    delivery:[delivery],archive:[archive],log:[log]
  },[{from:"delivery",to:"log",mode:"wait"}]);
}
