// @vitest-environment node
import { expect, it } from "vitest";
import { createSample } from "@/app/preview/sample";
import { dispatchNetwork, shipmentCases } from "@/app/preview/dispatch-example";
import { benchmarkResult, prepareBenchmark, retestSource, validateBenchmark,
  type BenchmarkInfo, type BenchmarkResult, type Observation } from "@/domain/cloud/benchmark";
import { cutoffStudy, replayCutoff, reviseCutoff, type CutoffContract } from "@/domain/cloud/cutoff-study";
import type { FeedbackGrades } from "@/domain/cloud/feedback-log";
import type { Version } from "@/domain/cloud/records";
import { workGraph } from "@/domain/cloud/topology";

const signal:CutoffContract={op:"gte",value:5,field:"margin",rounds:2,ceiling:90};
const info:BenchmarkInfo={id:"bench_"+"1".repeat(32),method:"answer.v1",cutoffs:[2,4,6,8],name:"Review",
  version:"bp_"+"b".repeat(32),cases:8,repetitions:2,trials:16,grader:"label",output:"accepted",
  createdAt:1,source:"agent",maxCostMicros:16*90};
const trial=(slot:number,initial:boolean,final:boolean):Observation=>({
  slot,project:"p"+slot,pass:final,state:"completed",closed:true,elapsedMs:100,costMicros:52,reserved:0,
  feedback:[{score:4,state:"revise",correct:initial,attempts:2,costMicros:20},
    {score:6,state:"accepted",correct:final,attempts:3,costMicros:32}]
});
function example() {
  const versions:Version[]=[];
  const root=dispatchNetwork((plan,origin)=>{
    const v:Version={plan,...origin,id:"bp_"+String(versions.length+1).repeat(32),state:"published",rev:1,pins:{},createdBy:"editor",createdAt:1};
    versions.push(v);
    return v;
  });
  const v=versions.at(-1)!;
  const spec=validateBenchmark({name:"Shipments",version:root.system,grader:"label",output:"accepted",cases:shipmentCases(),cutoffs:[-2,1],repetitions:1});
  return { v,spec,ctx:{id:info.id,source:"agent" as const,createdAt:22} };
}

it("replays four orderings at equality and never invents a round beyond an observed stop",()=>{
  const steps:FeedbackGrades=[{score:-2,state:"accepted",correct:true,costMicros:8,attempts:2},
    {state:"skipped",attempts:0,costMicros:0}];
  for(const op of ["lte","gte","gt","lt"] as const) {
    const choice={...signal,op};
    const inclusive=op.length===3;
    expect(replayCutoff(choice,-2,steps)).toEqual({outcome:inclusive?"right":"unknown",round:1,spent:8});
    expect(replayCutoff({...choice,rounds:1},-2,steps).outcome).toBe(inclusive?"right":"withheld");
  }
  for(const score of [undefined,NaN,Infinity,2.5,Number.MAX_SAFE_INTEGER+1]) {
    expect(replayCutoff(signal,0,[{...steps[0],score}]).outcome).toBe("unknown");
  }
});

it("groups repetitions by case, compares all attempts and selects the closest tied rule",()=>{
  const obs=Array.from({length:16},(_,s)=>trial(s,s!==10,s%8>1));
  const result=benchmarkResult(info,obs,undefined,{info,cases:[],rev:0,reviewRule:signal});
  expect(result.cutoffs).toMatchObject({state:"trial",origin:{value:4,gains:2,losses:1,savedMicros:512}});
  expect(result.cutoffs?.points.find(p=>p.value===4)).toMatchObject({
    correct:7,possible:7,gains:2,losses:1,wrong:1,unknown:0,withheld:0,released:16,rounds:16,costMicros:320,upperMicros:320
  });
  expect(result.cutoffs?.points.at(-1)).toMatchObject({correct:0,unknown:0,withheld:16,wrong:0,losses:6});
  expect(JSON.stringify(result)).not.toContain('"score"');
  for (const rows of [obs.slice(0,15),[...obs,obs[0]],obs.map((o,i)=>i?o:obs[1]),obs.map((o,i)=>i?o:{...o,slot:-1})]) {
    const pending=benchmarkResult(info,rows,undefined,{info,cases:[],rev:0,reviewRule:signal});
    expect(pending.complete).toBe(false);
    expect(pending.cutoffs).toBeUndefined();
    expect(JSON.stringify(pending)).not.toMatch(/"pass"|"correct"|"score"/);
  }
});

it("bounds the expense of a missing round and does not credit a case with another failed repetition",()=>{
  const obs=Array.from({length:16},(_,s)=>trial(s,true,s!==8));
  for(const index of [0,1]) Object.assign(obs[index],{costMicros:20,feedback:[
    {score:5,state:"accepted",correct:true,attempts:2,costMicros:20},
    {state:"skipped",attempts:0,costMicros:0}
  ]});
  const study=cutoffStudy({...info,cutoffs:[6]},signal,obs.map((observation,i)=>({index:i%8,observation})))!;
  expect(study.state).toBe("keep");
  expect(study.points[1]).toMatchObject({correct:6,possible:7,unknown:2,wrong:1,costMicros:768,upperMicros:908,
    differences:[[0,1,"unknown"],[1,1,"unknown"]]});
  expect(study.origin).toBeUndefined();
});

it("requires exact agreement with charged, completed, nonduplicated receipts to offer a change",()=>{
  const cells=Array.from({length:16},(_,i)=>({index:i%8,observation:trial(i,true,false)}));
  const bad=trial(0,true,false);
  for(const edit of [{pass:true},{state:"canceled"},{closed:false},{reserved:1},{project:"p3"},{slot:4},
    {costMicros:53},{feedback:[]},{feedback:undefined},{feedback:bad.feedback!.reverse()},
    {feedback:[{...trial(0,true,false).feedback![0],attempts:0},bad.feedback![0]]}]) {
    const rows=[{index:0,observation:{...trial(0,true,false),...edit} as Observation},...cells.slice(1)];
    expect(cutoffStudy(info,signal,rows)).toMatchObject({state:"incomplete",points:[]});
  }
  expect(cutoffStudy(info,{...signal,ceiling:51},cells)?.state).toBe("incomplete");
  expect(cutoffStudy(info,signal,[...cells,cells[0]])?.state).toBe("incomplete");
  expect(cutoffStudy({...info,normalizedDuplicates:1},signal,cells)?.state).toBe("descriptive");
  expect(cutoffStudy({...info,cases:7,trials:14},signal,cells.slice(0,14).map((c,i)=>({...c,index:i%7})))?.state).toBe("descriptive");
});

it("refuses a replay that gains one case but would release more wrong answers",()=>{
  const cells=Array.from({length:16},(_,i)=>{
    const o=trial(i,i===0||i===8,false);
    o.feedback![1].state="exhausted";
    o.feedback![1].score=3;
    o.state="failed";
    return {index:i%8,observation:o};
  });
  const result=cutoffStudy(info,signal,cells)!;
  expect(result.state).toBe("keep");
  expect(result.points[0]).toMatchObject({correct:1,gains:1,wrong:14});
  expect(result.origin).toBeUndefined();
});

it("registers the exact released output and comparison, rejecting bad alternatives and incompatible teams",()=>{
  const {v,spec,ctx}=example();
  const a=prepareBenchmark(spec,ctx,v);
  expect(a.reviewRule).toMatchObject({rounds:3,value:0,op:"gte",field:"margin",ceiling:17700});
  for (const cutoffs of [[],Array.from({length:13},(_,i)=>i+1),[.2],[2,2],[0],[Number.MAX_SAFE_INTEGER+1]]) {
    expect(()=>prepareBenchmark(validateBenchmark({...spec,cutoffs}),ctx,v)).toThrow();
  }
  const pairs=[{input:'{"x":2, "y":3}',expected:"ok"},{input:'{"y":3,"x":2}',expected:"miss"}];
  expect(prepareBenchmark({...spec,cases:pairs},ctx,v).info.normalizedDuplicates).toBe(1);
  expect(()=>prepareBenchmark({...spec,output:v.plan.tasks[0].id},ctx,v)).toThrow(/released answer/);
  expect(()=>prepareBenchmark(spec,ctx,{...v,hierarchy:undefined})).toThrow(/ordered/);
  v.hierarchy!.feedback!.accept.op="eq";
  expect(()=>prepareBenchmark(spec,ctx,v)).toThrow(/ordered/);
});

it("ties the follow-up to the same parent, output, grader and tolerance and rejects search during confirmation",()=>{
  const {v,spec,ctx}=example();
  const prior=prepareBenchmark(spec,ctx,v);
  const origin={method:"review-cutoff.v1" as const,benchmark:ctx.id,parent:v.id,output:spec.output,field:"margin",
    op:"gte" as const,from:0,value:-2,cases:12,gains:2,losses:1,savedMicros:7080,grader:spec.grader};
  const next={...v,...reviseCutoff(v,origin),id:"bp_"+"7".repeat(32),parent:v.id};
  const retest={...spec,baseline:v.id,baselineOutput:spec.output,version:next.id,cutoffs:undefined};
  expect(retestSource(retest,next)).toBe(prior.info.id);
  const followup=prepareBenchmark(retest,ctx,next,v,prior);
  expect(followup.retest).toEqual({source:prior.info.id,repeated:12,duplicates:0});
  expect(prepareBenchmark({...retest,cases:shipmentCases(true)},ctx,next,v,prior).retest?.repeated).toBe(0);
  expect(()=>prepareBenchmark({...retest,cutoffs:[3]},ctx,next,v,prior)).toThrow(/fresh comparison/);
  for(const altered of [{grader:"text" as const},{baseline:"another"},{output:"child"},{baselineOutput:"child"}]) {
    expect(retestSource({...retest,...altered},next)).toBeUndefined();
  }
  const numeric={...next,cutoff:{...origin,grader:"number" as const,tolerance:.002}};
  expect(retestSource({...retest,grader:"number",tolerance:.003},numeric)).toBeUndefined();
  expect(retestSource({...retest,grader:"number",tolerance:.002},numeric)).toBe(prior.info.id);
  expect(()=>reviseCutoff(v,{...origin,from:4})).toThrow(/no longer matches/);
  expect(()=>reviseCutoff(v,{...origin,parent:next.id})).toThrow(/no longer matches/);
  const mismatch=structuredClone(v);
  mismatch.plan.tasks.find(t=>t.id==="check2")!.rule!.value=10;
  expect(()=>reviseCutoff(mismatch,origin)).toThrow(/disagrees/);
  expect(v.hierarchy!.feedback!.accept.value).toBe(0);
  expect(next.hierarchy!.feedback!.accept.value).toBe(-2);
  expect(next.hierarchy!.frames).toEqual(v.hierarchy!.frames);
  expect(next.plan.tasks.filter(t=>t.guard||t.rule).map(t=>(t.guard??t.rule)?.value)).toEqual([-2,-2,-2]);
});

it("tests a frozen shipment draft on genuinely different inputs and catches a reversal within the human limit",async()=>{
  const s=createSample(), version=s.exampleDispatch(), benchmark=s.compareDispatch(version);
  const report=(id:string)=>s.read("/api/cloud?benchmark="+id) as Promise<BenchmarkResult>;
  const study=await report(benchmark);
  expect(study.cutoffs?.origin).toMatchObject({from:0,value:-2,cases:12,gains:2,losses:1,savedMicros:7080});
  expect(study.cutoffs?.points.find(p=>p.value===4)).toMatchObject({unknown:5,correct:5,possible:10});
  const request={action:"decisionDraft" as const,benchmark};
  const {version:draft,evaluation}=await s.write(request) as {version:Version;evaluation:{id:string}};
  expect(await s.write(request)).toMatchObject({version:{id:draft.id},evaluation:{id:evaluation.id}});
  expect(()=>s.compareDispatch(draft.id)).toThrow();
  await s.write({action:"review",decision:"test",report:evaluation.id,version:draft.id,testing:{revision:draft.rev,projects:12}});
  const check=s.compareDispatch(draft.id);
  const result=await report(check);
  expect(result).toMatchObject({complete:true,baseline:{consistent:8},candidate:{consistent:7},comparison:{gains:2,losses:3},
    review:{source:benchmark,signal:"hold",extraCostMicros:-17700,repeated:0,duplicates:0}});
  expect(result.cutoffs).toBeUndefined();
  expect(s.compareDispatch(draft.id)).toBe(check);
  expect(await s.read("/api/cloud?version="+draft.id)).toMatchObject({state:"testing",testing:{started:12}});
  expect(workGraph(s.snapshot()).links).toEqual(expect.arrayContaining([
    {from:"benchmark:"+benchmark,to:"system:"+draft.id,relation:"selects"},
    {from:"benchmark:"+check,to:"benchmark:"+benchmark,relation:"reviews"}
  ]));
});
