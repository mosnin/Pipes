import { composeSystems, type Hierarchy, type Wiring } from "@/domain/cloud/hierarchy";
import { planOf, type Plan, type TaskInput } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/records";

/** A synthetic support service with the same intake and handoff on both
 * routes. Field work takes longer. Changes to the assumed service mix
 * never change the actual turn decisions, approvals or side effects. */
export function recoveryNetwork(register:(plan:Plan,origin?:{hierarchy:Hierarchy;sources:string[]},root?:boolean)=>Version){
  const part=(name:string,goal:string,tasks:TaskInput[])=>register(planOf({name,goal,
    tasks:tasks.map(task=>({costMicros:1200,failureRate:.012,role:"Service",...task}))}));
  const intake=part("Intake","Assemble the service history.",[
    {id:"site",title:"Identify site",durationMs:4000},
    {id:"logs",title:"Collect error history",durationMs:7000}
  ]);
  const response=part("Resolution","Choose a service route and prepare the repair.",[
    {id:"route",title:"Classify incident",routes:["remote","field"],durationMs:5000},
    {id:"reset",title:"Prepare remote reset",needs:["route"],when:{task:"route",route:"remote"},durationMs:12000},
    {id:"crew",title:"Find field technician",needs:["route"],when:{task:"route",route:"field"},durationMs:41000},
    {id:"join",title:"Check repair plan",needs:["reset","crew"],merge:["reset","crew"],durationMs:6000}
  ]);
  const review=part("Handoff","Confirm the plan with the on-call engineer.",[
    {id:"review",title:"Approve repair brief",role:"On-call engineer",kind:"approval",durationMs:12000,costMicros:0,failureRate:0}
  ]);
  function join(name:string,goal:string,left:Version,right:Version,a:string,b:string,deadlineMs?:number){
    const wiring:Wiring={parts:[{id:a,version:left.id},{id:b,version:right.id}],links:[{from:a,to:b,mode:"results"}]};
    const {plan,hierarchy,sources}=composeSystems({name,goal,wiring,
      policy:{parallelism:6,attempts:2,target:.90,...(deadlineMs?{deadlineMs}:{})}},[left,right]);
    return register(plan,{hierarchy,sources},deadlineMs !== undefined);
  }
  const desk=join("Service desk","Prepare a response from the site history.",intake,response,"intake","repair");
  return join("Service recovery","Prepare a repair brief within the response deadline.",desk,review,"desk","handoff",156000);
}
