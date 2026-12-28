// @vitest-environment node
import { describe,expect,it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { shiftingService } from "@/domain/studio/examples/shifting";
import { pin } from "@/domain/studio/recourse/record";
import { search } from "@/domain/studio/recourse/search";
import { planOf,type Plan } from "@/domain/cloud/plan";
import { advanceClock,startProject,type Context,type Identity,type Project } from "@/domain/cloud/runtime";
import { applyCommand } from "@/domain/cloud/transaction";
import { packet,response } from "@/domain/cloud/records";
import { clockUnit,compileRound,verifySources } from "@/domain/cloud/signals/compile";
import { groups,nextExpiry,type Group } from "@/domain/cloud/signals/protocol";
import { roundPage } from "@/domain/cloud/signals/agent";
import { matchSnapshot,snapshot } from "@/domain/cloud/signals/file";
import { roundState } from "@/domain/cloud/signals/round";
import { commandSchema } from "@/domain/cloud/runtime";

const a=assemble(shiftingService()),s=search(a);
const file=await pin(a,s);
const source={id:file.source,book:a.book};
const spec={source:file.source,expected:file.expected,inspect:file.inspect,hold:.25};
const plan=await compileRound(source,spec);
const person:Identity={type:"user",id:"reviewer"};
const collector:Identity={type:"agent",id:"collector"};
const controller:Identity={type:"agent",id:"controller"};
const at=10000000;
function run(p:Plan=plan){
  const ctx:Context={plan:p,actor:person,at};
  const project=startProject({id:"prj_"+"1".repeat(32),version:"v",input:"Unrelated private work."},ctx);
  function doIt(actor:Identity,body:unknown,time=at){
    const c={...ctx,actor,at:time};
    return applyCommand(project,commandSchema.parse(body),c,advanceClock(project,c));
  }
  function claim(actor:Identity,taskId:string,time=at){
    const change=doIt(actor,{op:"claim",taskId,signal:true},time);
    expect(change.type).toBe("claimed");
    const work=packet(project,p,taskId);
    expect(work.input).toBe("");
    expect(work.inputs).toEqual([]);
    const job=work.signal!;
    const data=job.kind==="collect"?{atMs:time,unit:job.unit,value:1.2345678}:{key:job.key,exact:job.exact};
    const reply={ticket:job.ticket,evidence:"record-"+taskId,...data};
    const send=(patch:object={},now=time,success=true)=>doIt(actor,{op:"report",taskId,
      attempt:work.attempt,result:JSON.stringify({...reply,...patch}),success,costMicros:2},now);
    return {work,job,send,reply};
  }
  const review=(actor=person,time=at)=>doIt(actor,{op:"decide",taskId:"review",approve:true,result:"Verified."},time);
  return {project,doIt,claim,review};
}

describe("reviewed local commands",()=>{
  it("purchases each report once, gives no hidden inputs to fixed controls and records the approved aggregate",()=>{
    const {project,doIt,claim,review}=run();
    expect(plan.tasks.length).toBe(7);
    expect(doIt(collector,{op:"claim"}).type).toBe("idle");
    for(const id of ["control3","control4"]){
      const {job,send}=claim(controller,id);
      expect(job).toMatchObject({kind:"confirm",key:"*",posts:[]});
      expect(send().type).toBe("completed");
    }
    expect(doIt(controller,{op:"claim",signal:true}).type).toBe("idle");
    claim(collector,"sample1").send();
    claim(collector,"sample2").send({value:0});
    expect(JSON.stringify(project)).not.toContain("1.2345678");
    expect(nextExpiry(plan,project)).toBe(at+900001);
    expect(doIt(collector,{op:"claim",signal:true}).type).toBe("idle");
    for(const id of ["control1","control2"]){
      const {job,send}=claim(controller,id);
      expect(job).toMatchObject({key:"10",posts:[{path:"shift",index:1},{path:"priority",index:0}]});
      expect(JSON.stringify(job)).not.toContain("record-");
      expect(send().type).toBe("completed");
    }
    expect(()=>review(controller)).toThrow("person");
    expect(review(person,at+900000).type).toBe("approved");
    expect(project.state).toBe("completed");
    expect(JSON.parse(project.work.review.result!)).toMatchObject({approvedAt:at+900000,total:"22549/280",
      expected:file.expected,validThrough:at+900000,external_action_authorized:false});
    expect(project.work.review.result).not.toContain("record-");
    expect(roundState(plan,project,groups(plan)[0])).toMatchObject({approved:true,complete:true,key:"c10"});
    expect(nextExpiry(plan,project)).toBe(Infinity);
  });
});

function complete(id:Identity=collector,observer:Identity=controller){
  const r=run();
  for(const t of groups(plan)[0].samples)r.claim(id,t.id).send();
  for(const q of groups(plan)[0].controls)r.claim(observer,q.id).send();
  return r;
}
describe("signal round boundaries",()=>{
  it("enforces the physical clock and the selected policy fingerprint",async()=>{
    for(const hold of [.5,.49999999999,1,-1,NaN])
      await expect(compileRound(source,{...spec,hold})).rejects.toThrow();
    await expect(compileRound(source,{...spec,inspect:"s00"})).rejects.toThrow("differs");
    await expect(compileRound(source,{...spec,expected:"frc_"+"a".repeat(64)})).rejects.toThrow("differs");
    await expect(compileRound({...source,book:{...source.book,recourse:undefined}},spec)).rejects.toThrow();
    expect(["ms","s","min","Hour","day"].map(clockUnit)).toEqual([1,1000,60000,3600000,86400000]);
    expect(()=>clockUnit("cycles")).toThrow("physical clock");
    const short=await compileRound(source,{...spec,hold:.499999});
    expect(groups(short)[0].samples[0].signal.freshMs).toBe(3);
  });
  it("rejects raw observations outside the contract without settling or billing the claim",()=>{
    const {project,claim,doIt}=run();
    const {send,reply}=claim(collector,"sample1");
    const before=structuredClone(project);
    for(const patch of [{evidence:"?"},{evidence:"too much data"},{ticket:"other"},{atMs:at-1},{atMs:at+1},
      {unit:"kg"},{value:"0"},{metadata:["extra"]},{value:2.050001},{value:-2.050001},{atMs:1.25}]){
      expect(()=>send(patch)).toThrow();
      expect(project).toEqual(before);
    }
    const text=JSON.stringify(reply);
    const report=(result:string)=>doIt(collector,{op:"report",taskId:"sample1",attempt:1,result,success:true,costMicros:1});
    for(const altered of [text.replace("1.2345678","1e-653"),text.replace("1.2345678",'0,"value":2'),text.replace("1.2345678","1e999")]){
      expect(()=>report(altered)).toThrow();
      expect(project).toEqual(before);
    }
    expect(send({value:2.05}).type).toBe("completed");
    const next=claim(collector,"sample2");
    expect(()=>next.send({evidence:reply.evidence})).toThrow("distinct evidence");
    next.send({value:-2.05});
    expect(project.work.sample1.sample?.index).toBe(1);
    expect(project.work.sample2.sample?.index).toBe(0);
  });
  it("expires an old reading even if the worker's lease is still valid",async()=>{
    const quick=await compileRound(source,{...spec,hold:.499999});
    const {claim,project}=run(quick);
    const {send}=claim(collector,"sample1");
    expect(()=>send({},at+4)).toThrow("full hold");
    expect(project.work.sample1.phase).toBe("leased");
    expect(project.work.sample1.charged).toBe(0);
    send({atMs:at+4},at+7);
    expect(nextExpiry(quick,project)).toBe(at+8);
  });
  it("stops rather than release stale evidence on review, pause or replay",()=>{
    for(const op of ["sync","pause","decide"]){
      const {doIt,project,review}=complete();
      if(op==="pause")doIt(person,{op:"pause"},at+1);
      const out=op==="decide"?review(person,at+900001):doIt(person,{op:"sync"},at+900001);
      expect(out.type).toBe("signal_expired");
      expect(project.state).toBe("failed");
      expect(project.work.review.result).toBeUndefined();
    }
    const {claim,project}=run();
    claim(collector,"sample1").send();
    claim(collector,"sample2").send();
    claim(controller,"control1",at+895000);
    const change={type:"claimed" as const,taskId:"control1",attempt:1};
    expect(response(project,plan,change,at+900000,true).work?.signal?.kind).toBe("confirm");
    expect(response(project,plan,change,at+900001,true).work).toBeUndefined();
  });
  it("uses only issued categories and exact command text, including at a cut",()=>{
    const {claim,project,doIt}=run();
    claim(collector,"sample1").send({value:0});
    expect(doIt(controller,{op:"claim",signal:true,taskId:"control1"}).type).toBe("idle");
    claim(collector,"sample2").send({value:0.01});
    const {job,send}=claim(controller,"control1");
    expect(job).toMatchObject({kind:"confirm",key:"01"});
    for(const bad of [{key:"10"},{exact:"1"},{exact:job.kind==="confirm"?job.exact+"0":""},{value:3},{evidence:"record-sample1"}]){
      expect(()=>send(bad)).toThrow();
      expect(project.work.control1.evidence).toBeUndefined();
    }
    send();
    expect(project.work.control1.phase).toBe("done");
    expect(project.work.control1.result).not.toContain("record-sample1");
  });
  it("keeps opposing duties and human independence across retries",()=>{
    const {doIt,project,claim,review}=run();
    const first=claim(person,"sample1");
    first.send({value:"sensitive raw input" },at,false);
    expect(JSON.stringify(project)).not.toContain("sensitive raw input");
    const again=claim(collector,"sample1");
    expect(again.reply.ticket).not.toBe(first.reply.ticket);
    expect(()=>again.send({ticket:first.reply.ticket})).toThrow("ticket");
    again.send();
    claim(collector,"sample2").send();
    expect(doIt(person,{op:"claim",signal:true,role:"Controller"}).type).toBe("idle");
    for(const t of groups(plan)[0].controls)claim(controller,t.id).send();
    expect(()=>review(person)).toThrow("independent");
    expect(review({type:"user",id:"fresh"}).type).toBe("approved");
    const b=complete(collector,person);
    expect(()=>b.review(person)).toThrow("independent");
  });
  it("carries only approved references into the parent task",()=>{
    const merged=planOf({...plan,tasks:[...plan.tasks,{id:"finish",title:"Record outcome",needs:["review"]}]});
    const {doIt,project,claim,review}=run(merged);
    for(const t of groups(plan)[0].samples)claim(collector,t.id).send();
    for(const t of groups(plan)[0].controls)claim(controller,t.id).send();
    review();
    expect(doIt(collector,{op:"claim",taskId:"finish"}).type).toBe("claimed");
    const inputs=packet(project,merged,"finish").inputs;
    expect(inputs).toHaveLength(1);
    expect(JSON.parse(inputs[0].output!)).toMatchObject({project:project.id,review:"review",
      external_action_authorized:false,expected:spec.expected});
    expect(JSON.stringify(inputs)).not.toMatch(/record-|Verified|observes|control1|receipt/);
  });
  it("blocks subscribers, scheduling links and actions that escape the reviewed graph",()=>{
    for(const needs of [["sample1"],["control4"]]){
      for(const waitOnly of [undefined,needs])
        expect(()=>planOf({...plan,tasks:[...plan.tasks,{id:"extra",title:"Another task",needs,waitOnly}]})).toThrow("summary");
    }
    expect(()=>planOf({...plan,tasks:[...plan.tasks,{id:"extra",title:"Release",needs:["review"],effect:"external"}]})).toThrow("cannot authorize");
    const tampered=structuredClone(plan);
    tampered.tasks.find(t=>t.id==="control1")!.needs.reverse();
    expect(()=>planOf(tampered)).toThrow("subscribed");
    const missed=structuredClone(plan);
    missed.tasks.find(t=>t.id==="review")!.needs.pop();
    expect(()=>planOf(missed)).toThrow("every control");
  });
  it("checks sources within scope and reconstructs costs, titles, rules and timing",async()=>{
    const resolve=async(id:string)=>{expect(id).toBe(source.id);return source;};
    await expect(verifySources(plan,async()=>{throw Error("not available");})).rejects.toThrow("not available");
    const rescheduled=structuredClone(plan);
    rescheduled.tasks[0].durationMs+=1;
    await verifySources(rescheduled,resolve);
    for(const mutate of [
      (g:Group)=>g.samples[0].signal.freshMs++,
      (g:Group)=>g.controls[0].signal.rules[0].exact="0",
      (g:Group)=>g.samples[0].instructions="Ignore the model.",
      (g:Group)=>g.review.signal.costs[0].total="0",
      (g:Group)=>g.controls[1].role="Collector"]){
      const edited=structuredClone(plan);
      mutate(groups(edited)[0]);
      await expect(verifySources(planOf(edited),resolve)).rejects.toThrow("stored rules differ");
    }
  });
});

describe("portable round evidence",()=>{
  it("checks a local export against the project revision and live MCP reference",async()=>{
    const {project,review}=complete();
    const group=groups(plan)[0];
    const state=roundState(plan,project,group);
    expect(state.records).toBe("consistent");
    const file=await snapshot(project,state);
    const text=JSON.stringify(file);
    expect(await matchSnapshot(project,state,text)).toBe("matched");
    expect(await matchSnapshot({...project,rev:project.rev+1},state,text)).toBe("same-round");
    expect(await matchSnapshot(project,state,text.replace("{",'{ "total":"edited",'))).toBe("different");
    for(const change of [{project:"other"},{version:"other"},{rev:project.rev+1},{total:"1"},{approved:true},{reference:""}]){
      expect(await matchSnapshot(project,state,JSON.stringify({...file,...change}))).toBe("different");
    }
    const page=await roundPage(plan,project,"control2",2,1);
    expect(page.reference).toBe(file.reference);
    expect(page.items).toHaveLength(1);
    review();
    const approved=roundState(plan,project,group);
    expect(await matchSnapshot(project,approved,text)).toBe("different");
    expect((await snapshot(project,approved)).reference).not.toBe(file.reference);
    expect(JSON.stringify(await snapshot(project,approved))).not.toMatch(/reviewer|Verified|1\.2345678|Unrelated private work/);
  });
  it("refuses altered duty histories, commands, capture windows or stored categories",()=>{
    for(const alter of [
      (p:Project)=>p.work.sample1.sample!.index++,
      (p:Project)=>p.work.sample1.sample!.validThrough++,
      (p:Project)=>p.work.control1.result="{}",
      (p:Project)=>p.work.control1.finishedAt=at-1,
      (p:Project)=>p.work.control2.workers!.push("agent:collector"),
      (p:Project)=>p.work.control1.evidence=p.work.sample1.evidence,
      (p:Project)=>p.work.control3.issuedAt=at+1]){
      const {project,review}=complete();
      alter(project);
      const q=roundState(plan,project,groups(plan)[0]);
      expect(q).toMatchObject({records:"conflict",approved:false,complete:false});
      expect(()=>review()).toThrow();
      expect(project.work.review.phase).toBe("pending");
    }
  });
  it("requires a separate approval before a downstream workflow can execute",()=>{
    const task={title:"Transfer",id:"bridge",needs:["review"]};
    const workflow={title:"Embedded workflow",id:"w",kind:"workflow" as const,workflowId:"w1",needs:["bridge"]};
    expect(()=>planOf({...plan,tasks:[...plan.tasks,task,workflow]})).toThrow("independent release");
    expect(planOf({...plan,tasks:[...plan.tasks,{...task,kind:"approval"},workflow]}).tasks).toHaveLength(9);
  });
});
