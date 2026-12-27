import { composeSystems,type Hierarchy,type Wiring } from "@/domain/cloud/hierarchy";
import { planOf,type Plan,type TaskInput } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/records";

/** Synthetic components used only by the disposable workspace. No workflow,
 * account, external action or LLM call is required for the exercise. */
export function researchNetwork(register:(plan:Plan,origin?:{hierarchy:Hierarchy;sources:string[]})=>Version) {
  const make=(name:string,goal:string,tasks:TaskInput[])=>register(planOf({name,goal,
    tasks:tasks.map(t=>({costMicros:4500,durationMs:25000,failureRate:.015,...t}))}));
  function join(name:string,goal:string,parts:Record<string,[Version,string?]>,links:Wiring["links"]) {
    const wiring={parts:Object.entries(parts).map(([id,[v,label]])=>({id,version:v.id,label})),links};
    const {plan,hierarchy,sources}=composeSystems({name,goal,wiring},Object.values(parts).map(([v])=>v));
    return register(plan,{hierarchy,sources});
  }
  const protocol=make("Research protocol","Freeze a question and an acceptance test.",[
    {id:"question",title:"Define the claim",role:"Principal investigator",doneWhen:"Record the population, effect size and time horizon."},
    {id:"method",title:"Freeze the test protocol",role:"Methodologist",needs:["question"],doneWhen:"Record the conditions that would contradict the claim."}
  ]);
  const audit=make("Evidence review","Review an independent set of sources.",[
    {id:"sample",title:"Select a source set",role:"Researcher",instructions:"Use the assigned review stream. Report a citation, date and selection criteria. Mark missing evidence."},
    {id:"reproduce",title:"Check the claim",role:"Analyst",needs:["sample"],doneWhen:"Explain the method, result and uncertainty."},
    {id:"limit",title:"Test a counterexample",role:"Critic",needs:["sample"],doneWhen:"Identify the strongest competing explanation."},
    {id:"record",title:"Consolidate the finding",role:"Researcher",needs:["reproduce","limit"],costMicros:2500}
  ]);
  make("Evidence review with conflict check", "Screen for conflicting interests alongside the independent review.", [
    ...audit.plan.tasks,
    { id: "conflicts", title: "Review disclosed interests", role: "Ethics reviewer", needs: ["sample"],
      doneWhen: "List relevant interests and unresolved affiliations. Keep this note inside the review.", costMicros: 3200, durationMs: 45_000 }
  ]);
  const grade=make("Evidence grading","Reconcile findings against a frozen protocol.",[
    {id:"compare",title:"Check consistency",role:"Methodologist",doneWhen:"List claims supported by both reviews and unresolved differences."}
  ]);
  const packet=make("Review packet","Prepare a common protocol for both reviewers.",[
    {id:"packet",title:"Share the frozen question",role:"Coordinator",doneWhen:"Provide the same review instructions to each team. Exclude prior answers."}
  ]);
  const pair=join("Independent reviews","Run an internal review and a separate replication.",{
    packet:[packet],original:[audit,"Primary review"],replica:[audit,"Replication"],compare:[grade]
  },[{from:"packet",to:"original",mode:"results"},{from:"packet",to:"replica",mode:"results"},
    {from:"original",to:"replica",mode:"wait"},{from:"original",to:"compare",mode:"results"},{from:"replica",to:"compare",mode:"results"}]);
  const stream=join("Research stream","Separate the protocol from the review of the evidence.",{
    protocol:[protocol],review:[pair,"Review pair"],decision:[grade,"Protocol check"]
  },[{from:"protocol",to:"review",mode:"results"},{from:"protocol",to:"decision",mode:"results"},{from:"review",to:"decision",mode:"results"}]);
  const council=make("Decision record","Review the two evidence streams and decide whether to proceed.",[
    {id:"recommend",title:"Draft the decision",role:"Principal investigator",doneWhen:"State which criteria passed and any remaining objections."},
    {id:"review",title:"Approve the recommendation",kind:"approval",needs:["recommend"],role:"Chair",costMicros:0,durationMs:120000,failureRate:0}
  ]);
  return join("Research council","Compare efficacy and feasibility, reproduce the evidence independently and submit a recommendation for human review.",{
    effect:[stream,"Efficacy"],delivery:[stream,"Feasibility"],council:[council]
  },[{from:"effect",to:"council",mode:"results"},{from:"delivery",to:"council",mode:"results"}]);
}
