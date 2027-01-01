// @vitest-environment node
import { expect,it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { snapshot } from "@/domain/studio/release";
import { checkTransition } from "@/domain/studio/transitions/agent";
import { shiftTransfer } from "@/domain/studio/examples/shift-transfer";
import { planOf,type Plan } from "@/domain/cloud/plan";
import { advanceClock,commandSchema,startProject,type Identity } from "@/domain/cloud/runtime";
import { applyCommand } from "@/domain/cloud/transaction";
import { packet } from "@/domain/cloud/records";
import { restrictions } from "@/domain/cloud/duties";
import { eligible,positions } from "@/lib/convex/workOffers";
import { groups } from "@/domain/cloud/timed/protocol";
import { compileTimed,verifyTimed } from "@/domain/cloud/timed/compile";
import { historyFor,timedPage } from "@/domain/cloud/timed/ledger";
import { reviewRequest } from "@/domain/cloud/timed/events";

const a=assemble(shiftTransfer()),source=await snapshot(a);
const prepare=async(rule?:object,clock?:object)=>{
  const q=await checkTransition(a,{show:"timed",preset:"transfer",rule,timing:{clock}});
  if(!("digest" in q))throw Error("Expected a timing study.");
  return {source:source.id,expected:q.digest,preset:"transfer",rule,clock};
};
const spec=await prepare(),plan=await compileTimed(source,spec);
const expanded=await compileTimed(source,await prepare({bound:0,before:[["east.moved","west.moved"]],agents:2,workers:{"east.moved":2}}));
const person:Identity={id:"coordinator",type:"user"},worker:Identity={id:"observer",type:"agent"};
const other:Identity={id:"second",type:"agent"};
const claim={op:"claim",timed:true,readOnly:true,leaseSeconds:15};
const version="bp_"+"a".repeat(32);
function run(v=plan){
  const ctx={plan:v,actor:person,at:1000};
  const p=startProject({id:"prj_"+"1".repeat(32),version,input:"Private project details."},ctx);
  const g=groups(v)[0];
  function act(who:Identity,body:unknown,now=1000){
    const c={...ctx,actor:who,at:now};
    return applyCommand(p,commandSchema.parse(body),c,advanceClock(p,c));
  }
  function lease(index:number,duration:number,who=worker,seat=0,time=1000){
    const t=g.stages[index].members[seat],taskId=t.id;
    const c=act(who,{...claim,taskId},time);
    expect(c.type).toBe("claimed");
    const work=packet(p,v,t.id);
    expect(work.input).toBe("");
    expect(work.inputs).toEqual([]);
    expect(work.timed?.external_action_authorized).toBe(false);
    const {unit,issued,ticket,value}=work.timed!;
    const receipt={ticket,unit,issued,arrived:issued+duration,value,evidence:"location-"+taskId};
    const submit=(patch:object|string={},at=time,user=who)=>act(user,{op:"report",attempt:c.attempt,
      taskId,result:typeof patch==="string"?patch:JSON.stringify({...receipt,...patch}),costMicros:5,success:true},at);
    return {receipt,work,submit};
  }
  function review(index=0,patch:object={},user=person,approve=true,time=1000){
    const t=g.stages[index].review,q=reviewRequest(v,p,t)!;
    const record={reading:4,evidence:"review-"+index,unit:q.bound.unit,checked:q.earliest,
      ...(q.handoff&&{handoff:{value:56,unit:q.handoff.unit}}),...patch};
    return act(user,{op:"decide",approve,taskId:t.id,result:approve?JSON.stringify(record):"Decline"},time);
  }
  return {p,g,act,lease,review};
}

it("issues the same first ticket terms, then follows only observed history and replays the anonymous journal",async()=>{
  for(const east of [1,2,3]){
    const {p,act,g,lease,review}=run();
    expect(act(worker,{op:"claim"}).type).toBe("idle");
    expect(act(worker,{...claim,taskId:g.stages[1].members[0].id}).type).toBe("idle");
    const first=lease(0,east);
    expect(first.work.timed).toMatchObject({round:1,issued:0,earliest:1,latest:3,path:"east.moved"});
    expect(first.submit().type).toBe("completed");
    expect(act(worker,claim).type).toBe("idle");
    expect(review().type).toBe("approved");
    const replay=async()=>{
      const history=historyFor(plan,p,g.review.id);
      expect(JSON.stringify(history)).not.toMatch(/observer|location-|coordinator|prj_/);
      return checkTransition(a,{show:"timed",preset:"transfer",timing:{show:"follow",expected:spec.expected,history}});
    };
    expect(await replay()).toMatchObject({tick:3+east,status:"wait",items:["west.moved"]});
    expect(act(person,claim).type).toBe("idle");
    const second=lease(1,1);
    expect(second.receipt.issued).toBe(east+3);
    expect(second.submit().type).toBe("completed");
    expect(review(1).type).toBe("approved");
    expect(p.state).toBe("completed");
    expect(await replay()).toMatchObject({status:"complete",basis:"records",
      match:{world:east-1,plan:east-1,handoff:{observed:56,modeled:56,unit:"kwh"}}});
    const page=timedPage(plan,p,g.review.id,1,2);
    expect(page).toMatchObject({total:4,reviewed:2,next:3,external_action_authorized:false});
    expect(JSON.stringify(page)).not.toMatch(/observer|ticket|coordinator|Private/);
    expect(JSON.parse(p.work[g.review.id].result!)).toMatchObject({world:east-1,finish:east+4,external_action_authorized:false});
    expect(p.work[g.review.id].result).not.toMatch(/ticket|location-|coordinator|review-/);
  }
});

it("distinguishes a schedule rehearsal from a checked terminal record and replays an observed deviation",async()=>{
  const r=run();
  r.lease(0,2).submit();r.review();r.lease(1,1).submit();r.review(1);
  const h=historyFor(plan,r.p,r.g.review.id);
  expect(h.handoff).toEqual({value:56,unit:"kwh"});
  const replay=(patch:object={})=>checkTransition(a,{show:"timed",preset:"transfer",
    timing:{show:"follow",expected:spec.expected,history:{...h,...patch}}});
  for(const patch of [{handoff:undefined},{handoff:{value:56,unit:"Wh"}},{handoff:{value:55,unit:"kwh"}},
    {completed:[h.completed[0]]},{completed:[]},{completed:[h.completed[0],{...h.completed[1],checked:7}]},
    {format:undefined}]){
    expect(await replay(patch)).toMatchObject({basis:("format" in patch?"schedule":"records"),status:"held",items:[]});
  }
  const rehearsal=await replay({format:undefined,handoff:undefined});
  expect(rehearsal).toMatchObject({basis:"schedule",status:"complete"});
  expect(rehearsal).not.toHaveProperty("match");
});

it("checks the claim guard, actor, cost and receipt before consuming a lease",()=>{
  const {g,p,act,lease}=run();
  const id=g.stages[0].members[0].id;
  for(const patch of [{turn:true},{signal:true},{measurement:true},{readOnly:false},{timedGuard:{version,expected:spec.expected,cap:1,attempt:1}}])
    expect(()=>act(worker,{...claim,...patch})).toThrow();
  for(const patch of [{version:"bp_"+"b".repeat(32)},{expected:"fag_"+"0".repeat(64)},{attempt:2},{review:"no"},{cap:4999},{before:1000},{before:999}])
    expect(act(worker,{...claim,taskId:id,timedGuard:{version,expected:spec.expected,cap:5000,...patch}}).type).toBe("idle");
  const {receipt,submit}=lease(0,2);
  expect(()=>submit({},1000,other)).toThrow();
  for(const patch of [{ticket:"foreign"},{evidence:""},{unit:"hour"},{extra:4},{arrived:1.5},
    JSON.stringify(receipt).replace("{",'{"arrived":3,'),JSON.stringify(receipt).replace('"arrived":2','"arrived":2.00000000000000001')]){
    expect(()=>submit(patch)).toThrow();
    expect(p.work[id]).toMatchObject({phase:"leased",charged:0});
  }
  expect(submit().type).toBe("completed");
  expect(()=>submit()).toThrow();
  expect(p.work[id].charged).toBe(5);
});

it("halts on observations outside the verified model and preserves a paid counterexample",()=>{
  for(const patch of [{issued:1},{arrived:0},{arrived:4},{value:0}]){
    const {p,g,lease}=run();
    expect(lease(0,1).submit(patch).type).toBe("failed");
    expect(p.state).toBe("failed");
    expect(p.work[g.stages[0].members[0].id]).toMatchObject({charged:5,phase:"failed"});
    expect(()=>historyFor(plan,p,g.review.id)).toThrow("stopped");
  }
  for(const patch of [{reading:-1},{checked:1},{checked:5}]){
    const r=run();r.lease(0,1).submit();
    expect(r.review(0,patch).type).toBe("rejected");
    expect(r.p.state).toBe("failed");
  }
  const z=run();z.lease(0,3).submit();z.review();
  expect(()=>z.lease(1,1).submit({evidence:"review-0"})).toThrow("separate evidence");
  const r=run();r.lease(0,2).submit();r.review();r.lease(1,1).submit();
  expect(()=>r.review(1,{handoff:undefined})).toThrow();
  expect(r.review(1,{handoff:{unit:r.g.program.handoff!.unit,value:55}}).type).toBe("rejected");
  expect(r.p.state).toBe("failed");
});
it("separates observers, attempted work, and reviewers across retries and indexed work offers",()=>{
  const {p,g,act,lease,review}=run(expanded),[first,second]=g.stages[0].members;
  const initial=lease(0,2,person);
  const access=restrictions(expanded,p,[second]);
  const row={restrictions:access,id:"prj",roles:[],readRoles:[],timedRoles:[second.role],rev:1,updatedAt:1,nextCheck:10000};
  expect([...positions(row,false).keys()]).toContain("timed:"+second.role);
  const offer=(who:string)=>eligible(row,second.role,true,false,who,false,[],0,false,true);
  expect(offer("user:"+person.id)).toBeNull();
  expect(offer("agent:"+worker.id)).toMatchObject({roles:[second.role]});
  expect(offer("agent:"+worker.id)).not.toHaveProperty("restrictions");
  expect(eligible(row)).toBeNull();
  expect(act(person,{...claim,taskId:second.id}).type).toBe("idle");
  const replacement=lease(0,2,worker,0,17000);
  expect(replacement.work.taskId).toBe(first.id);
  expect(()=>replacement.submit({ticket:initial.receipt.ticket})).toThrow("ticket");
  expect(replacement.submit().type).toBe("completed");
  expect(act(person,{...claim,taskId:second.id},17000).type).toBe("idle");
  expect(lease(0,2,other,1,17000).submit().type).toBe("completed");
  expect(()=>review(0,{},worker,true,17000)).toThrow();
  expect(()=>review(0,{},person,true,17000)).toThrow("cannot review");
  const lead={type:"user" as const,id:"lead"};
  expect(review(0,{},lead,true,17000).type).toBe("approved");
  expect(act(lead,claim,17000).type).toBe("idle");
  const bad=run(expanded);
  bad.lease(0,2,person,0).submit();
  expect(bad.lease(0,3,worker,1).submit().type).toBe("failed");
  expect(bad.p.reason).toContain("disagree");
});
it("requires an exact release, projections and topology, and refuses inadmissible schedules",async()=>{
  await verifyTimed(plan,async()=>source);
  await expect(compileTimed(source,{...spec,strategy:"fixed"})).rejects.toThrow("verified");
  await expect(compileTimed(source,{...spec,strategy:"hindsight"})).rejects.toThrow();
  await expect(compileTimed(source,{...spec,expected:"fag_"+"0".repeat(64)})).rejects.toThrow("evidence changed");
  const copy=structuredClone(source);
  copy.book.time.dt=.5;
  await expect(compileTimed(copy,spec)).rejects.toThrow("saved assembly");
  const sparse=structuredClone(plan);groups(sparse)[0].program.stages[1].starts[1]=6;
  await expect(verifyTimed(planOf(sparse),async()=>source)).rejects.toThrow("timing policy");
  const change=(mutate:(p:Plan)=>void)=>{const v=structuredClone(plan);mutate(v);expect(()=>planOf(v)).toThrow();};
  change(v=>v.tasks.splice(1,1));
  change(v=>delete v.tasks[2].waitOnly);
  change(v=>v.tasks[0].effect="external");
  change(v=>v.tasks.push({...v.tasks[0],id:"leak",timed:undefined,needs:[v.tasks[0].id]}));
  change(v=>v.tasks.push({...v.tasks[0],id:"send",timed:undefined,effect:"external",needs:[v.tasks[3].id]}));
  const noGoal={dispatch:[[0,0],[4,6]],duration:{"east.moved":[1,3]},review:1,deadline:7};
  const fixed=await compileTimed(source,{...await prepare(undefined,noGoal),strategy:"fixed"});
  expect(groups(fixed)[0].program.stages.map(s=>s.starts)).toEqual([[0],[5]]);
});
