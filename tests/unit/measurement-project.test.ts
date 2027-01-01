import {beforeAll,describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {cooling} from "@/domain/studio/examples/cooling";
import {coolingBench} from "@/domain/studio/calibration/bench";
import {snapshot,type Release,type StudyRecord} from "@/domain/studio/release";
import {study} from "@/domain/studio/study";
import {commissioning} from "@/domain/studio/decision/bench";
import {checkDecision,fromFit} from "@/domain/studio/decision/simulate";
import {classifyMeasurement,measurementRoutes,ticketFor} from "@/domain/cloud/measurement";
import {dispatchPlan,dispatchSpec,planDigest} from "@/domain/cloud/measurement-plan";
import {planOf,linePlan, type Plan} from "@/domain/cloud/plan";
import {advanceClock,finalize,status,transition,startProject,type Command,type Identity,type Change} from "@/domain/cloud/runtime";
import {packet,versionInfo,retainedMeasurement,type Version} from "@/domain/cloud/records";
import {composeSystems,outline,ports} from "@/domain/cloud/hierarchy";
import {assessEnvelope} from "@/domain/cloud/envelope";
import {screen} from "@/domain/cloud/evaluation";
import {pathsOf} from "@/domain/cloud/paths";
import {measurementLayout} from "@/domain/cloud/measurement-layout";

const a=assemble(cooling());
const human:Identity={type:"user",id:"r"};
const worker:Identity={type:"agent",id:"observer"};
const projectId="prj_"+"a".repeat(32);
const id="bp_"+"0".repeat(32);
const publish=(plan:Plan,key=id):Version=>({id:key,state:"published",plan,createdAt:123,createdBy:"user",rev:1,pins:{}});
let release:Release, source:string, expected:string;
let draft:Awaited<ReturnType<typeof dispatchPlan>>,plan:Plan;
beforeAll(async()=>{
  release=await snapshot(a);
  source=release.id;
  expected=await planDigest(source,checkDecision(a,commissioning()).spec);
  draft=await dispatchPlan(release,{source,expected});
  plan=draft.plan;
});

function run(system=plan) {
  const events:Change[]=[];
  let at=250;
  const context=(actor:Identity)=>({plan:system,at,actor});
  const p=startProject({id:projectId,input:"independent records",version:id},context(human),events);
  function send(cmd:Command,actor=worker) {
    at+=100;
    advanceClock(p,context(actor));
    const change=transition(p,cmd,context(actor));
    events.push(change);
    finalize(p,system,events,at);
    return change;
  }
  function claim(measurement=true) {
    const c=send({op:"claim",measurement,readOnly:true,leaseSeconds:15});
    expect(c.type).toBe("claimed");
    return packet(p,system,c.taskId!);
  }
  function reading(value:number) {
    const w=claim();
    const {ticket,unit,timeUnit,at,test}=w.measurement!;
    expect(w.inputs).toEqual([]);
    expect(w.routes).toBeUndefined();
    expect(w.measurement).not.toHaveProperty("bands");
    const record={ticket,unit,timeUnit,at,value,trial:"r"+test,evidence:"e"+test};
    send({op:"report",taskId:w.taskId,attempt:w.attempt,success:true,costMicros:430,result:JSON.stringify(record)});
    return w.taskId;
  }
  return {p,events,send,claim,reading,clock:(dt:number)=>{at+=dt;return advanceClock(p,context(human));},info:()=>status(p,system,at)};
}

describe("a reusable system of independent observations",()=>{
  it("derives every branch, cost and digest from the pinned source",async()=>{
    expect(draft.measuring).toMatchObject({source,models:4,branches:8,choices:4,tests:3,depth:2,credits:3,fixed:5,limit:3,trials:56});
    expect(ports(plan)).toEqual({inputs:["observe_1"],outputs:["finding"]});
    expect(versionInfo({...publish(plan),...draft})).not.toHaveProperty("measurementSpec");
    expect(planOf(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    expect(await dispatchPlan(release,{source,expected,spec:commissioning()})).toEqual(draft);
    expect(()=>dispatchSpec.parse({source,expected,matrix:[]})).toThrow();
    await expect(dispatchPlan(release,{source,expected,spec:{...commissioning(),budget:9}})).rejects.toThrow(/changed/);
    await expect(dispatchPlan({...release,id:"fs_"+"0".repeat(64)},{source,expected})).rejects.toThrow(/saved source/);
    for(const spec of [{...commissioning(),budget:2},{...commissioning(),tests:[]}]){
      const sum=await planDigest(source,checkDecision(a,spec).spec);
      await expect(dispatchPlan(release,{source,expected:sum,spec})).rejects.toThrow(/Resolve/);
    }
  });

  it("keeps model lineage only on an unchanged measurement procedure",()=>{
    const published={...publish(plan),...draft};
    const next=structuredClone(plan);
    next.policy.attempts=3;
    next.tasks[0].priorityMs=5500;
    next.tasks[0].durationMs=2200;
    next.tasks[0].costMicros=104;
    expect(retainedMeasurement(published,next).measuring?.plan).toBe(expected);
    const observer=next.tasks.find(t=>!!t.waitOnly)!;
    observer.waitOnly=[];
    expect(retainedMeasurement(published,next)).toEqual({});
    const change=structuredClone(plan);
    change.tasks[0].measurement!.bands[0][1]-=.01;
    expect(retainedMeasurement(published,change)).toEqual({});
    change.tasks[0]=plan.tasks[0];
    change.tasks.find(t=>t.kind==="approval")!.instructions="Different decision";
    expect(retainedMeasurement(published,change)).toEqual({});
  });

  it("uses every replayed calibration member, and no worker, if one action covers all",async()=>{
    const inputs=coolingBench();
    for(const t of inputs.calibration!.channels)t.tolerance*=40;
    const data=study(a,inputs);
    const sx="sx_"+"1".repeat(32);
    const record:StudyRecord={id:sx,release:source,created:"2026-12-20",engine:"test",candidates:9,trials:1,
      selected:0,confirmed:true,safe:true,improved:false,study:data};
    const {worlds:_worlds,...base}=commissioning();
    const spec={...base,target:{...base.target,min:1,max:9999},tests:[],budget:0};
    const digest=await planDigest(source,checkDecision(a,{...spec,worlds:fromFit(data)}).spec,sx);
    const params={source,expected:digest,study:sx,spec};
    const compiled=await dispatchPlan(release,params,{},record);
    expect(compiled.measuring).toMatchObject({models:9,branches:1,depth:0,credits:0,study:sx});
    expect(compiled.plan.tasks.map(t=>t.kind)).toEqual(["approval"]);
    expect(run(compiled.plan).info().reviews).toEqual(["review_1"]);
    await expect(dispatchPlan(release,{...params,spec:{...spec,worlds:[{}]}},{},record)).rejects.toThrow(/omit worlds/);
    await expect(dispatchPlan(release,params)).rejects.toThrow(/calibration/);
    await expect(dispatchPlan(release,params,{},{...record,release:"another"})).rejects.toThrow(/calibration/);
  });

  it("allows one correct review per path with a common result and no extra leases",()=>{
    expect(pathsOf(plan)).toHaveLength(8);
    const {paths}=assessEnvelope(plan,undefined,{leases:4,reviews:1,actions:0});
    for(const path of paths) {
      expect(path.reserve.ok).toBe(true);
      const n=path.decisions.length;
      expect(path.initial.total).toEqual({leases:n,reviews:1,actions:0,budgetMicros:n*10000});
      expect(path.reserve.total.leases).toBe(n*2);
      expect(path.tasks).toBe(n+2);
    }
    for(const width of [310,700,1500]) {
      const graph=measurementLayout(plan,width)!;
      expect(graph.positions.size).toBe(12);
      for(const position of graph.positions.values()){
        expect(position.x+graph.card).toBeLessThanOrEqual(graph.w);
        expect(position.y+graph.height).toBeLessThanOrEqual(graph.h);
      }
    }
    const always=structuredClone(plan);
    for(const t of always.tasks)t.failureRate=0;
    const report=screen(always,321,1000);
    expect(report.passed).toBe(1000);
    expect(report.attempts).toBe(1000+Math.round(report.meanCostMicros/10));
  });

  it("never lets a worker pick a model, vote on a reading or attach external effects",()=>{
    const first=plan.tasks[0],last=plan.tasks.at(-1)!;
    for(const fields of [{routes:[...first.routes!].reverse()},{routes:undefined},{voteLimit:3},{effect:"external"},{kind:"approval"}])
      expect(()=>planOf({...plan,tasks:[{...first,...fields},...plan.tasks.slice(1)]})).toThrow();
    for(const fields of [{skills:["extract"]},{waitOnly:[last.needs[0]]},{voteLimit:5},{merge:undefined},{effect:"external"}])
      expect(()=>planOf({...plan,tasks:[...plan.tasks.slice(0,-1),{...last,...fields}]})).toThrow();
    expect(()=>planOf({...plan,tasks:[...plan.tasks,{id:"send",title:"Send",effect:"external",needs:["finding"]}]})).toThrow(/approval/);
    expect(()=>planOf({...plan,tasks:[{id:"a",title:"a"},{id:"b",title:"b"},{...last,needs:["a","b"],merge:["a","b"]}]})).toThrow(/Competing/);
  });

  it("rejects conflicting reports without consuming the observation",()=>{
    const {p,send,clock,claim,info}=run();
    expect(send({op:"claim",measurement:false,leaseSeconds:15}).type).toBe("idle");
    const first=claim(),taskId=first.taskId;
    clock(16000);
    expect(p.work[taskId]).toMatchObject({phase:"pending",charged:10000});
    const current=claim(),{at,unit,timeUnit,ticket}=current.measurement!;
    expect(ticket).toBe(ticketFor(projectId,taskId,2));
    const good={ticket,at,unit,timeUnit,trial:"x",evidence:"r2.id",value:301.5};
    const report={op:"report" as const,attempt:2,taskId,success:true,costMicros:42,result:JSON.stringify(good)};
    for(const patch of [{ticket:first.measurement!.ticket},{at:0},{value:null},{trial:" "},{extra:1},{timeUnit:"min"},{unit:"c"}]){
      expect(()=>send({...report,result:JSON.stringify({...good,...patch})})).toThrow();
    }
    expect(()=>send({...report,route:"M1_4"})).toThrow(/derives/);
    expect(info()).toMatchObject({spent:10000,active:1});
    send(report);
    expect(info()).toMatchObject({spent:10042,active:0});
    expect(p.work[taskId]).toMatchObject({phase:"done",route:"M1_4",trial:"x"});
  });

  it("retains every closed endpoint, but cannot guess at missing evidence",()=>{
    const probe={...plan.tasks[0].measurement!,bands:[[0,0,1],[1,1,2],[2,4,5]] as [number,number,number][]};
    const classify=(value:number)=>classifyMeasurement(probe,"t",JSON.stringify({
      ticket:"t",trial:"1",evidence:"one",value,at:2,timeUnit:"hour",unit:"k"
    }),[]).route;
    expect([0,1,2,3,4,5].map(classify)).toEqual(["M1","M1_2","M2",undefined,"M3","M3"]);
    expect(()=>measurementRoutes({...probe,bands:[[0,0,2],[1,1,2]]})).toThrow(/smaller/);
    expect(()=>measurementRoutes({...probe,bands:[[1,0,1],[1,2,3]]})).toThrow(/distinct/);
    expect(()=>measurementRoutes({...probe,bands:Array.from({length:9},(_,i)=>[i,i,i])})).toThrow(/eight/);
    const {p,reading,info,claim}=run();
    const id=reading(303);
    expect(p.state).toBe("failed");
    expect(p.work[id]).toMatchObject({attempt:1,phase:"failed",evidence:"e0"});
    expect(info()).toMatchObject({spent:430,reviews:[],ready:[]});
    expect(()=>claim()).toThrow(/ended/);
    expect(p.work.finding.result).toBeUndefined();
  });

  it("cannot merge a denial, a skipped review, or an agent decision",()=>{
    const {p,send,reading,info}=run();
    reading(301.5);reading(4.2);
    const cmd={op:"decide" as const,approve:true,taskId:"review_2",result:"Evidence valid."};
    expect(()=>send(cmd)).toThrow(/person/);
    expect(()=>send({...cmd,taskId:"review_1"},human)).toThrow(/pending/);
    send({...cmd,approve:false,result:"Unconfirmed."},human);
    expect(p.state).toBe("failed");
    expect(info().spent).toBe(860);
    expect(p.work.finding.result).toBeUndefined();
  });

  it.each(["results","wait"])("embeds two levels deep and preserves the %s boundary",mode=>{
    const inner=publish(plan);
    const wrapper=composeSystems({name:"Review",goal:"Review the readings",wiring:{
      parts:[{id:"trials",version:id}],links:[]
    }},[inner]);
    const nested={...publish(wrapper.plan,"bp_"+"1".repeat(32)),...wrapper};
    const archive=publish(linePlan({name:"Write",goal:"Prepare an abstract."}),"bp_"+"2".repeat(32));
    const outer=composeSystems({name:"Operate",goal:"Collect reviewed reports",wiring:{
      parts:[{id:"lab",version:nested.id},{id:"library",version:archive.id}],
      links:[{from:"lab",to:"library",mode}]
    }},[nested,archive]);
    const {p,send,info,reading,claim}=run(outer.plan);
    const initial=reading(301.5);
    expect(packet(p,outer.plan,initial,outer.hierarchy).instance?.path).toBe("lab.trials");
    reading(4.2);
    const [review]=info().reviews;
    expect(info().ready).toEqual([]);
    send({op:"decide",taskId:review,approve:true,result:"Verified original records."},human);
    const to=claim(false);
    const exit=outer.plan.tasks.find(t=>t.kind==="merge")!.id;
    expect(p.work[exit]).toMatchObject({phase:"done",result:"Verified original records.",joinedFrom:review,attempt:0,charged:0});
    expect(to.inputs).toEqual(mode==="wait"?[]:[{id:exit,output:"Verified original records."}]);
    expect(JSON.stringify(to)).not.toMatch(/4\.2|301\.5|trial|evidence/);
    const detail=outline(outer.plan,outer.hierarchy,"lab.trials",p);
    expect(detail.scope).toMatchObject({outputs:["finding"],observed:{done:4,skipped:8,attempts:2,spentMicros:860,state:"completed"}});
    send({op:"report",taskId:to.taskId,attempt:1,success:true,costMicros:53,result:"Prepared."});
    expect(info().spent).toBe(913);
    expect(p.state).toBe("completed");
  });
});
