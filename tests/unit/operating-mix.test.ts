// @vitest-environment node
import { expect, it } from "vitest";
import { createSample } from "@/app/preview/sample";
import type { Version, Report } from "@/domain/cloud/records";
import { explain, improveOne, timeline, caseSummary } from "@/domain/cloud/stress/timeline";
import { planOf, rankTasks } from "@/domain/cloud/plan";
import { evaluate, simulator } from "@/domain/cloud/evaluation";
import { simultaneousLower } from "@/domain/cloud/stress/binomial";
import { adverse, checkMix, distance, mean, neighborhood, region, tolerance, type Triple } from "@/domain/cloud/stress/geometry";
import { challenge, earlier, revisit } from "@/domain/cloud/stress/trials";
import { assess, defaultLimits, evidence } from "@/domain/cloud/stress/assess";
import { inspectStress, verifyStress, verifyRetest } from "@/domain/cloud/stress/server";
import { assignedReport,checkRetest } from "@/domain/cloud/stress/retest";

async function example(){
  const app=createSample();
  const id=app.exampleStress();
  expect(app.exampleStress()).toBe(id);
  const report=await app.read("/api/cloud?report="+id) as Report;
  const source=await app.read("/api/cloud?version="+report.version) as Version;
  return {app,source,report,study:await challenge(source,report)};
}

it("agrees with exact one-sided binomial limits, including all or no successes",()=>{
  for(const n of [1,96,131,256,512])for(const m of [1,3,12,192]){
    expect(simultaneousLower(n,0,m)).toBe(0);
    const known=Math.pow(.05/m,1/n);
    const end=simultaneousLower(n,n,m);
    expect(end).toBeLessThanOrEqual(known);
    expect(known-end).toBeLessThanOrEqual(.0000011);
    const first=1-Math.pow(1-.05/m,1/n);
    expect(simultaneousLower(n,1,m)).toBeLessThanOrEqual(first);
    expect(first-simultaneousLower(n,1,m)).toBeLessThanOrEqual(.0000011);
  }
  let last=0;
  for(let i=1;i<=256;i++){
    const lower=simultaneousLower(256,i,12);
    expect(lower).toBeGreaterThan(last);
    expect(lower).toBeLessThan(i/256);
    expect(lower).toBeLessThan(simultaneousLower(256,i,3));
    last=lower;
  }
  for(const args of [[1,2,1],[512,-1,2],[0,0,1],[2,1,0],[100,1,193],[513,4,10],[32,1.5,3]] as Triple[])
    expect(()=>simultaneousLower(...args)).toThrow();
});

it("resolves interior, singleton, empty, saturated and tied service regions",()=>{
  const {mix}=defaultLimits();
  expect(region([[1,0,0]],1)).toEqual([[100,0,0]]);
  expect(region([[1,0,0],[0,1,0]],.6)).toEqual([]);
  expect(neighborhood(mix,0)).toEqual([mix]);
  expect(neighborhood(mix,100)).toHaveLength(3);
  expect(tolerance(mix,[1,1,1],1)).toBe(100);
  expect(tolerance(mix,[.8,.8,.8],.9)).toBeNull();
  expect(tolerance(mix,[1,0,1],.8)).toBe(0);
  expect(adverse(mix,[.8,.8,.8],100)).toMatchObject({weights:mix,moved:0});
  for(const shift of [0,1,10,19,51,80,99,100]){
    const rates:Triple=[1,.67,.8];
    const w=adverse(mix,rates,shift);
    expect(distance(w.weights,mix)).toBe(w.moved);
    expect(w.moved).toBeLessThanOrEqual(shift);
    expect(w.weights[1]).toBe(Math.min(100,20+shift));
    for(let i=0;i<=100;i+=2)for(let j=0;j<=100-i;j+=2){
      const q:Triple=[100-i-j,i,j];
      if(distance(q,mix)<=shift&&mean(q,rates)+1e-13<w.rate)throw new Error("Adverse mix is not minimal.");
    }
  }
  for(const row of [[34,33,34],[100,-1,1],[1,1],[12.5,12.5,75]])
    expect(()=>checkMix(row as Triple,0)).toThrow();
});

it("tests every branch, replays paired failures and separates search, evaluation and confirmation draws",async()=>{
  const {source,report,study}=await example();
  expect(study).toMatchObject({changed:true,trials:256,cells:12,target:.9,original:"review"});
  expect(source.hierarchy?.frames.some(f=>f.path==="desk.repair")).toBe(true);
  expect(study.paths).toHaveLength(2);
  expect(await challenge(source,report)).toEqual(study);
  const reserved=earlier(report.report,study.paths.length);
  const outside=new Set<number>();
  for(const path of study.paths){
    expect(path.cells.map(c=>c.profile)).toEqual(["normal","slow","outage"]);
    for(const c of path.cells){
      for(const s of [c.current,c.proposed])
        expect(s.passed+Object.values(s.failures).reduce((a,b)=>a+b,0)).toBe(study.trials);
      expect(c.proposed.passed-c.current.passed).toBe(c.gains-c.losses);
      if(c.incident){
        const {seed}=c.incident;
        expect(reserved.has(seed)).toBe(false);
        expect(outside.has(seed)).toBe(false);
        expect(revisit(source.plan,study,path.path,{seed,profile:c.profile})).toEqual(c.incident);
      }
    }
    for(const c of path.cells)if(c.incident)outside.add(c.incident.seed);
  }
  expect(outside.size).toBeGreaterThan(0);
  expect(()=>revisit(source.plan,study,3,{seed:1,profile:"slow"})).toThrow();
  await expect(challenge({...source,id:"unrelated"},report)).rejects.toThrow(/exact system/);
  const single={...report,report:evaluate(source.plan,{seed:31,trials:96,rounds:1})};
  const unchanged=await challenge(source,single);
  expect(unchanged).toMatchObject({cells:6,changed:false});
  expect(assess(unchanged,defaultLimits()).verdict).not.toBe("review");
});

it("holds an uncertain estimate, binds the reviewed range and independently retests a nested draft",async()=>{
  const {app,source,report,study}=await example();
  const initial=defaultLimits();
  const atRisk=assess(study,initial);
  expect(atRisk).toMatchObject({state:"uncertain",verdict:"uncertain",paths:2,losses:0,proposed:{binding:{path:2}}});
  expect(atRisk.proposed.sample.min.rate).toBeGreaterThan(study.target);
  expect(atRisk.proposed.binding.worst.rate).toBeLessThan(study.target);
  expect(assess(study,{...initial,shift:100}).state).toBe("miss");
  const limits={...initial,shift:atRisk.proposed.limit!};
  expect(limits.shift).toBeGreaterThanOrEqual(0);
  expect(limits.shift).toBeLessThan(initial.shift);
  expect(assess(study,{...limits,shift:limits.shift+1}).verdict).toBe("uncertain");
  expect(assess({...study,original:"hold"},limits).verdict).toBe("previous_hold");
  const regression=structuredClone(study);
  regression.paths[0].cells[2].losses=1;
  expect(assess(regression,limits).verdict).toBe("regression");
  const blocked={...initial,expected:(await evidence(study,initial)).expected};
  await expect(verifyStress(source,report,blocked)).rejects.toThrow(/evidence/);
  const proof=await evidence(study,limits);
  const stress={...limits,expected:proof.expected};
  await expect(verifyStress(source,report,{...stress,shift:initial.shift})).rejects.toThrow(/changed/);
  await expect(verifyStress(source,{...report,id:"different"},stress)).rejects.toThrow(/changed/);
  await expect(verifyStress(source,report,{...stress,proposed:{}})).rejects.toThrow();
  expect(await verifyStress(source,report,stress)).toEqual(proof);
  const request={action:"refine",key:"once",report:report.id,stress} as const;
  const result=await app.write(request) as {version:{id:string};evaluation:{id:string}};
  expect(await app.write(request)).toEqual(result);
  const draft=await app.read("?version="+result.version.id) as Version;
  const confirmation=await app.read("?report="+result.evaluation.id) as Report;
  expect(draft).toMatchObject({state:"draft",hierarchy:source.hierarchy,sources:source.sources,stress:proof,plan:{policy:study.proposed}});
  expect(confirmation.version).toBe(draft.id);
  expect(confirmation.report.seed).toBe((report.report.seed+0x9e3779b9)>>>0);
  expect(confirmation.report.seed).not.toBe(study.seed);
  expect(source.stress).toBeUndefined();
  expect(draft.stress?.retest).toEqual({objective:report.report.objective,seed:confirmation.report.seed,trials:report.report.trials});
  const fresh=await evidence(await challenge(draft,confirmation),limits);
  expect(assignedReport(draft,confirmation)).toBe(true);
  expect(checkRetest(draft,confirmation,fresh)).toBeUndefined();
  expect(checkRetest(draft,confirmation,{...fresh,source:source.id})).toMatch(/assigned/);
  expect(checkRetest(draft,confirmation,{...fresh,shift:fresh.shift-1})).toMatch(/assigned/);
  expect(checkRetest(draft,confirmation,{...fresh,losses:1})).toMatch(/missed/);
  expect(checkRetest(draft,confirmation,{...fresh,current:{...fresh.current,least:.2}})).toMatch(/missed/);
  await expect(verifyRetest(draft,report)).rejects.toThrow(/assigned/);
  const other=await app.write({action:"evaluate",version:draft.id,options:{...draft.stress!.retest,seed:101,rounds:1}}) as Report;
  const release={action:"review",decision:"publish",version:draft.id} as const;
  await expect(app.write({...release,report:other.id})).rejects.toThrow(/assigned/);
  await app.write({...release,report:confirmation.id});
  expect((await app.read("?version="+draft.id) as Version).state).toBe("published");
});

it("offers the same evidence as a compact answer, a single nested route, a region or a path table",async()=>{
  const {source,report,study}=await example();
  const call=(input:unknown)=>inspectStress(source,report,input);
  const summary=await call({});
  expect(summary).toMatchObject({verdict:"uncertain",paths:2,perCell:256});
  expect(summary).not.toHaveProperty("proposal");
  expect(JSON.stringify(summary).length).toBeLessThan(1150);
  const limits={...defaultLimits(),shift:0};
  const {expected}=await evidence(study,limits);
  expect(await call(limits)).toMatchObject({expected,verdict:"review",proposal:{report:report.id,stress:{...limits,expected}}});
  expect(await call({...limits,show:"region"})).toMatchObject({expected,axes:["normal","slow","outage"],region:{proposed:expect.any(Array)}});
  expect(await call({...limits,show:"paths"})).toMatchObject({expected,columns:expect.any(Array)});
  const one=await call({...limits,path:2});
  expect(one).toMatchObject({expected,path:2,cells:expect.arrayContaining([expect.objectContaining({profile:"slow",incident:expect.any(Object),location:expect.any(Object)})])});
  for(const bad of [{path:3},{path:2,show:"region"},{mix:[0,10,80]},{shift:12.3},{shift:-1},{show:"all"},{expected}]){
    await expect(call(bad)).rejects.toThrow();
  }
});

it("traces the exact terminal event, identifies upstream changes and bounds the returned detail",async()=>{
  const {source,report,study}=await example();
  const profile="slow",path=2;
  const trace=explain(source,study,path,profile);
  expect(trace.walk.result).toMatchObject({reason:"deadline",elapsedMs:156000});
  expect(trace.walk.rows.some(r=>r.state==="deadline"&&r.scheduled>r.end)).toBe(true);
  expect(trace.field).toBe("durationMs");
  expect(trace.successes[0]).toMatchObject({instance:"desk.repair",before:41000,after:32800});
  expect(trace.successes[0].task).not.toBe(trace.walk.result.task);
  for(const row of trace.walk.rows){
    expect(row.start).toBeGreaterThanOrEqual(row.ready);
    expect(row.end).toBeGreaterThanOrEqual(row.start);
    expect(row.end).toBeLessThanOrEqual(trace.walk.result.elapsedMs);
  }
  const {seed}=trace.walk.result;
  const counter=improveOne(source.plan,trace.successes[0].task,trace.field);
  expect([...rankTasks(counter)]).toEqual([...rankTasks(source.plan)]);
  expect(timeline(counter,study.proposed,{profile,seed},path).result).toMatchObject({reason:"passed"});
  const args={path,incident:profile};
  const brief=await inspectStress(source,report,args);
  expect(brief).not.toHaveProperty("trace");
  expect(brief).toMatchObject({probes:{field:"durationMs",passed:trace.successes.length}});
  expect(await inspectStress(source,report,{...args,offset:0})).toMatchObject({offset:0,steps:trace.walk.rows.length,trace:expect.any(Array)});
  for(const q of [{incident:"slow"},{offset:0},{path,offset:0},{...args,offset:800},{...args,show:"region"},{path:2,incident:"unknown"}])
    await expect(inspectStress(source,report,q)).rejects.toThrow();
  expect(()=>explain(source,study,2,"normal")).toThrow();
});

it("traces a queued task, dropped work, denied spending, retry and local decision without changing the scheduler",()=>{
  const plan=planOf({name:"Replay",goal:"Test observations.",tasks:Array.from({length:25},(_,i)=>({
    id:"t"+i,title:"Probe "+i,costMicros:6,durationMs:i===0?2000:1200,failureRate:0
  })),policy:{parallelism:2,budgetMicros:500}});
  const input={seed:123,profile:"normal"} as const;
  const verify=(p:typeof plan)=>{
    const observed=timeline(p,p.policy,input,1);
    expect(observed.result).toEqual(simulator(p)(p.policy,input,0));
    return observed;
  };
  const base=verify(plan);
  expect(base.rows.filter(row=>row.start>row.ready)).toHaveLength(23);
  const low=verify({...plan,policy:{...plan.policy,budgetMicros:6}});
  expect(low.rows.map(r=>r.state)).toEqual(["stopped","budget"]);
  const failures=verify({...plan,policy:{...plan.policy,attempts:3},tasks:plan.tasks.map(t=>({...t,failureRate:1}))});
  expect(failures.rows.some(r=>r.state==="retry")).toBe(true);
  expect(failures.rows.some(r=>r.state==="failed")).toBe(true);
  expect(failures.rows[0].state).toBe("retry");
  const local=verify({...plan,tasks:plan.tasks.map((t,i)=>i?t:{...t,kind:"rule" as const})});
  expect(local.rows[0]).toMatchObject({attempt:0,start:0,end:0,state:"done"});
  const example=caseSummary({} as Version,{path:1,profile:"normal",field:"costMicros",walk:base,current:base.result,probes:[],successes:[]},0);
  expect(example).toMatchObject({next:20,steps:25});
  if("trace" in example)expect(example.trace).toHaveLength(20);
});
