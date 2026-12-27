// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { benchmarks } from "@/domain/cloud/benchmarks";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { createRunService } from "@/domain/runs/service";
import { composeSystems } from "@/domain/cloud/hierarchy";
import { feedbackCosts, feedbackExit, refineSystems, type Refinement } from "@/domain/cloud/feedback";
import { feedbackLedger } from "@/domain/cloud/feedback-log";
import { benchmarkResult, observeTrial, prepareBenchmark } from "@/domain/cloud/benchmark";
import { reach } from "@/domain/cloud/reach";
import { pathsOf } from "@/domain/cloud/paths";
import { inputsFor, planOf, type TaskInput } from "@/domain/cloud/plan";
import { packet, type Version } from "@/domain/cloud/records";
import { capacity, startProject, status, type Context, type Project } from "@/domain/cloud/runtime";
import { applyCommand } from "@/domain/cloud/transaction";
import { convexWorld, localProvider } from "../support/convex-world";

vi.mock("@/lib/admetos/events", async (original) => ({ ...(await original<typeof import("@/lib/admetos/events")>()), drainSoon: () => undefined }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const name = "Protocol review", goal = "Return the earliest eligible finding";
const policy = { target:0.5, attempts:2, budgetMicros:1_000_000, parallelism:4, deadlineMs:120000 };
const task = (id:string, needs:string[]=[]): TaskInput => ({ id, title:id, needs, role:id, costMicros:200, durationMs:100, failureRate:0 });
function source(index:number, tasks:TaskInput[]): Version {
  return {id:"bp_"+String(index).repeat(32), state:"published", createdBy:"owner",createdAt:10, rev:1,
    plan:planOf({name:"Team "+index,goal,tasks,policy}),pins:{}};
}
const build=source(1,[task("inspect"),task("write",["inspect"]), task("memo")]);
const review=source(2,[task("audit"),task("grade",["audit"]), task("notes")]);
const input = (rounds=3, separate=true):Refinement => ({ name,goal,policy,feedback:{
  build:{version:build.id,input:"inspect",output:"write"},
  review:{version:review.id,input:"audit",output:"grade"},
  rounds,separate,accept:{field:"score",op:"gte",value:80},
}});
const compile = (rounds=3, separate=true) => refineSystems(input(rounds,separate),[build,review]);
type Built = Pick<Version,"plan"|"hierarchy">;
const actor = (id:string) => ({type:"agent" as const,id});
function start(built: Built) {
  const context:Context={ actor:actor("start"),plan:built.plan,at:1000 };
  const p=startProject({id:"p",version:source(3,[task("x")]).id,input:"case"},context);
  const claim=(id:string,who=id) => {
    context.actor=actor(who);
    return applyCommand(p,{op:"claim",taskId:id,leaseSeconds:40},context,[]);
  };
  function send(id:string, result:string, success=true) {
    context.at+=20;
    return applyCommand(p,{op:"report",taskId:id,result,success,attempt:p.work[id].attempt,costMicros:100,
      usage:{inputTokens:20,outputTokens:10}},context,[]);
  }
  return {p,context,claim,send};
}
type Row = { role:string; instance:string; feedback:ReturnType<typeof packet>["feedback"]; inputs:string[] };
function execute(built:Built, scores:string[], answers:string[]=[], stopAfter=128) {
  const {plan,hierarchy}=built;
  const {p,context,claim,send}=start(built);
  const log:Row[]=[];
  for(let i=0; i<stopAfter && p.state==="running"; i++) {
    const id=status(p,plan,context.at).ready[0];
    const t=plan.tasks.find(t=>t.id===id)!;
    if (!t || claim(id,t.role).type!=="claimed") throw Error("No eligible "+id);
    const work=packet(p,plan,id,hierarchy);
    const round=work.feedback?.at(-1)?.round ?? 0;
    log.push({role:t.role,instance:work.instance?.path??"",feedback:work.feedback,inputs:work.inputs.map(v=>v.output!)});
    send(id,t.role==="write"?answers[round-1]??"draft"+round:t.role==="grade"?scores[round-1]:t.role);
  }
  return {p,log};
}
const pass='{"score":80,"note":"retain"}', redo='{"score":79,"note":"adjust"}';

it("exits on every possible round and only passes one original answer through the boundary",()=>{
  for(let max=1;max<=8;max++) {
    const built=compile(max);
    expect(pathsOf(built.plan)).toHaveLength(max);
    expect(feedbackCosts(built.plan)).toEqual(Array.from({length:max},(_,i)=>({first:(i+1)*1200,reserve:(i+1)*2400})));
    for(let selected=1;selected<=max;selected++) {
      const {p,log}=execute(built,Array.from({length:max},(_,i)=>i+1===selected?pass:redo));
      const ledger=feedbackLedger(built.hierarchy,p);
      expect(ledger).toMatchObject({delivered:true,acceptedRound:selected});
      expect(ledger.steps.map(s=>s.state)).toEqual(Array.from({length:max},(_,i)=>i+1===selected?"accepted":i<selected?"revise":"skipped"));
      expect(p.state).toBe("completed");
      expect(p.work[ledger.output].result).toBe("draft"+selected);
      expect(log).toHaveLength(selected*6);
      expect(capacity(p,built.plan)).toMatchObject({spent:selected*600,reserved:0});
      expect(log.filter(e=>e.role==="memo"||e.role==="notes").every(e=>e.inputs.length===0)).toBe(true);
      for(const [i,r] of log.filter(e=>e.role==="inspect").entries()) {
        expect(r.inputs).toEqual(i?["draft"+i,redo]:[]);
        expect(r.feedback?.[0]).toMatchObject({round:i+1,side:"build",limit:max});
      }
      expect(log.filter(e=>e.role==="audit").map(e=>e.inputs)).toEqual(Array.from({length:selected},(_,i)=>["draft"+(i+1)]));
      expect(ledger.steps[0].usage).toMatchObject({receipts:6,inputTokens:120,outputTokens:60});
      expect(JSON.stringify(ledger)).not.toContain("draft");
    }
  }
});

it("retains a failed final check without forwarding the last attempt or launching an enclosing consumer",()=>{
  const loop={...source(3,[task("x")]),...compile(3)};
  const output=source(4,[task("consume")]);
  const parent=composeSystems({name,goal,policy,wiring:{parts:[{id:"loop",version:loop.id},{id:"next",version:output.id}],
    links:[{from:"loop",to:"next",mode:"results"}]}},[loop,output]);
  for (const scores of [[redo,redo,redo],[redo,redo,'{"score":"98"}'],['{"score":90,"score":99}'],["bad json"]]) {
    const {p,log}=execute(parent,scores);
    const ledger=feedbackLedger(parent.hierarchy,p,"loop");
    expect(p.state).toBe("failed");
    expect(ledger.delivered).toBe(false);
    expect(p.work[ledger.output].result).toBeUndefined();
    expect(log.some(r=>r.role==="consume")).toBe(false);
    expect(ledger.steps.some(s=>s.state==="exhausted"||s.state==="invalid")).toBe(true);
  }
  const {p,log}=execute(parent,[redo,pass]);
  expect(p.state).toBe("completed");
  expect(log.at(-1)).toMatchObject({inputs:["draft2"],role:"consume"});
  expect(log.find(r=>r.instance==="loop.build2" && r.role==="inspect")?.feedback?.[0]).toMatchObject({path:"loop",round:2});
  expect(feedbackLedger(parent.hierarchy,p,"loop").acceptedRound).toBe(2);
});

it("enforces distinct identities across failed attempts, later rounds and copies",()=>{
  const built=compile();
  const {claim,send,p}=start(built);
  const first=built.plan.tasks.find(t=>t.role==="inspect")!.id;
  expect(claim(first,"critic").type).toBe("claimed");
  send(first,"retry",false);
  expect(claim(first,"maker").type).toBe("claimed");
  send(first,"check");
  for (const role of ["write","memo"]) {
    const id=built.plan.tasks.find(t=>t.role===role)!.id;
    claim(id,"maker"); send(id,"value");
  }
  for (const role of ["audit","grade","notes"]) {
    const id=built.plan.tasks.find(t=>t.role===role)!.id;
    for(const who of ["maker","critic"])expect(claim(id,who).type).toBe("idle");
    expect(claim(id,"other").type).toBe("claimed");
    send(id,role==="grade"?redo:"verified");
  }
  const again=status(p,built.plan,1100).ready[0];
  expect(claim(again,"other").type).toBe("idle");
  expect(claim(again,"maker").type).toBe("claimed");
  const loop={...source(3,[task("x")]),...built};
  const twice=composeSystems({name,goal,policy,wiring:{parts:[{id:"a",version:loop.id},{id:"b",version:loop.id}]}},[loop]);
  expect(new Set(twice.plan.tasks.flatMap(t=>t.duties?.map(d=>d.group)??[])).size).toBe(2);
  expect(compile(2,false).plan.tasks.some(t=>t.duties)).toBe(false);
});

it("refuses inaccessible answers, stale teams, unsupported actions and overlarge search spaces",()=>{
  const change=(tasks:TaskInput[])=>refineSystems(input(),[source(1,tasks),review]);
  expect(()=>refineSystems(input(),[build,{...review,state:"retired"}])).toThrow(/published/);
  expect(()=>change([task("inspect"),task("write")])).toThrow(/every route/);
  expect(()=>change([task("inspect"),{...task("write",["inspect"]),waitOnly:["inspect"]}])).toThrow(/every route/);
  expect(()=>change([task("inspect"),{...task("write",["inspect"]),kind:"approval"}])).toThrow(/read-only/);
  expect(()=>compile(9)).toThrow();
  const routes=["a","b","c","d"];
  const routed=source(1,[{...task("inspect"),routes}, ...routes.map(id=>({...task(id,["inspect"]),when:{task:"inspect",route:id}})),
    {...task("write",routes),kind:"merge",merge:routes}]);
  expect(()=>refineSystems(input(3),[routed,review])).toThrow(/32 reachable/);
  const built=compile();
  const m=built.plan.tasks.find(t=>t.guard)!;
  expect(inputsFor(m)).toHaveLength(2);
  const edit=(change:Partial<TaskInput>)=>planOf({...built.plan,tasks:built.plan.tasks.map(t=>t===m?{...t,...change}:t)});
  expect(()=>edit({guard:{...m.guard!,source:m.merge![0]}})).toThrow(/separate/);
  expect(()=>edit({guard:undefined})).toThrow(/final review/);
  expect(()=>edit({waitOnly:[m.merge![0]]})).toThrow(/one result/);
});

it("distinguishes correct reversals, reviewer errors, exhausted work and incomplete windows without leaking labels",()=>{
  const built=compile(2);
  const candidate={...source(3,[task("x")]),...built};
  const output=feedbackExit(built.hierarchy.feedback);
  const runs = [
    execute(built,[redo,pass],["miss","secret-answer"]),
    execute(built,[redo,pass],["secret-answer","miss"]),
    execute(built,[redo,redo],["secret-answer","secret-answer"]),
    execute(built,[pass],["miss"]),
    execute(built,[pass],["secret-answer"]),
    execute(built,[redo],["miss"],0),
  ];
  const suite=prepareBenchmark({name,version:candidate.id,output,grader:"label",repetitions:1,
    cases:runs.map((_,i)=>({input:"case"+i,expected:"secret-answer"}))},
  {id:"bench_"+"f".repeat(32),createdAt:1,source:"user"},candidate);
  const trial=(p:Project,slot:number)=>observeTrial({...p,input:"case"+slot,trial:{benchmark:suite.info.id,slot}},built.plan,suite,built.hierarchy);
  const observations=runs.map(({p},i)=>trial(p,i));
  const pending=benchmarkResult(suite.info,observations);
  expect(pending.candidate).toBeNull();
  expect(pending.trials.every(t=>t.pass===undefined)).toBe(true);
  expect(JSON.stringify(pending)).not.toMatch(/secret-answer|graded|wrongAccepted|correctHeld|revise"/);
  const p=runs.at(-1)!.p;
  p.state="canceled";
  observations[5]=trial(p,5);
  const done=benchmarkResult(suite.info,observations);
  expect(done.candidate).toMatchObject({executionFailures:2,passed:2,feedback:{paired:5,firstCorrect:3,finalCorrect:2,gains:1,losses:2,exhausted:1,
    extraCostMicros:1800,rounds:[
      {started:5,graded:5,correct:3,revised:3,accepted:2,wrongAccepted:1,goodRevised:2},
      {started:3,graded:3,correct:2,accepted:2,wrongAccepted:1,correctHeld:1}
    ]}});
  expect(JSON.stringify(done)).not.toMatch(/secret-answer|score|retain|adjust/);
});

for (const backend of ["fixture","convex"]) it.skipIf(backend==="convex"&&process.env.FABRIC1_LOAD!=="local")(
  "binds team releases and claim context to the workspace, commits a held answer test on "+backend,async()=>{
    const {repos,owner,other}=await (backend==="convex"?localProvider():convexWorld());
    const runtime={repos,runs:createRunService(repos),now:Date.now};
    const versions=catalog(runtime),jobs=projects(runtime),tests=benchmarks(runtime);
    async function publish(v:Version) {
      const report=await versions.evaluateVersion(owner,v.id,{seed:83,trials:64,rounds:1});
      await versions.review(owner,v.id,"publish",report.id);
      return versions.version(owner,v.id);
    }
    const team=async(id:string)=>publish(await versions.draft(owner,{plan:{name:id,goal,policy,tasks:[task(id)]}}));
    const maker=await team("inspect"), judge=await team("audit");
    const spec=input(2,false);
    spec.feedback.build={version:maker.id,input:"inspect",output:"inspect"};
    spec.feedback.review={version:judge.id,input:"audit",output:"audit"};
    await expect(versions.feedback(other,spec)).rejects.toMatchObject({code:"not_found"});
    const draft=await versions.feedback(owner,spec);
    expect((await versions.feedback(owner,spec)).id).toBe(draft.id);
    const v=await publish(draft);
    expect(v.sources).toEqual([maker.id,judge.id]);
    const suite=await tests.register(owner,{name,version:v.id,output:"accepted",grader:"text",repetitions:1,
      cases:[{input:"A",expected:"withheld-a"},{input:"B",expected:"withheld-b"}]},"register-feedback");
    const batch=await tests.launch(owner,{benchmark:suite.id,start:0,count:2,maxCostMicros:suite.maxCostMicros});
    for(const item of batch.items) {
      const key=item.project;
      const outputs=item.slot?["other",redo,"withheld-b",redo]:["other",redo,"withheld-a",pass];
      for(const [i,result] of outputs.entries()) {
        const grant=await jobs.execute(owner,key,{op:"claim",readOnly:true},"lease-"+i);
        const work=grant.work!;
        expect(work.instance?.path).toBe(["build1","review1","build2","review2"][i]);
        expect(work.feedback?.[0]).toMatchObject({round:i<2?1:2,side:i%2?"review":"build"});
        const replay=await jobs.execute(owner,key,{op:"claim",readOnly:true},"lease-"+i);
        expect(replay.replayed).toBe(true);
        expect(replay.work).toEqual(work);
        if (i<3) expect(JSON.stringify(work)).not.toContain("withheld-");
        if (i===2) expect(work.inputs.map(r=>r.output)).toEqual(["other",redo]);
        const cmd={op:"report",taskId:work.taskId,attempt:work.attempt,result,success:true,costMicros:80};
        await jobs.execute(owner,key,cmd,"report-"+i);
        expect((await jobs.execute(owner,key,cmd,"report-"+i)).replayed).toBe(true);
      }
      const detail=await jobs.detail(owner,key);
      expect(detail.info.state).toBe(item.slot?"failed":"completed");
      expect(detail.info.spent).toBe(320);
      expect(detail.project.work.accepted.result).toBe(item.slot?undefined:"withheld-a");
      const result=await tests.result(owner,suite.id);
      if (!item.slot) expect(result.candidate).toBeNull();
      else expect(result.candidate?.feedback).toMatchObject({recorded:2,paired:2,gains:1,losses:0,exhausted:1,extraCostMicros:320});
      expect(JSON.stringify(result)).not.toContain("withheld-");
    }
    const alternate=await versions.feedback(owner,{...spec,name:"Follow-up"});
    const evidence=await versions.evaluateVersion(owner,alternate.id,{seed:91,trials:64,rounds:1});
    await versions.review(owner,judge.id,"retire");
    await expect(versions.review(owner,alternate.id,"publish",evidence.id)).rejects.toMatchObject({code:"release_gate"});
    expect((await versions.version(owner,v.id)).state).toBe("published");
  },60_000);

it("executes a reviewer with its own review team, forwarding each output format only to its author",()=>{
  const solo=(index:number,id:string)=>source(index,[task(id)]);
  const answer=solo(1,"writer"), grade=solo(2,"assessor"), check=solo(3,"editor");
  const side=(v:Version)=>({version:v.id,input:v.plan.tasks[0].id,output:v.plan.tasks[0].id});
  const judges={...solo(4,"example"),...refineSystems({name,goal,policy,feedback:{
    build:side(grade),review:side(check),rounds:2,accept:{field:"valid",op:"eq",value:true}}},[grade,check])};
  const whole=refineSystems({name,goal,policy,feedback:{
    build:side(answer),review:{version:judges.id,input:"part1_t1",output:"accepted"},
    rounds:2,accept:{field:"score",op:"gte",value:80}}},[answer,judges]);
  expect(pathsOf(whole.plan)).toHaveLength(6);
  const {p,claim,send}=start(whole);
  const traces=[];
  for(const value of ["idea",pass,'{"valid":false}',redo,'{"valid":true}',"revision",pass,'{"valid":true}']) {
    const id=status(p,whole.plan,1100).ready[0];
    const t=whole.plan.tasks.find(t=>t.id===id)!;
    if(t.role!=="writer") expect(claim(id,"writer").type).toBe("idle");
    if(t.role==="editor") expect(claim(id,"assessor").type).toBe("idle");
    expect(claim(id,t.role).type).toBe("claimed");
    const w=packet(p,whole.plan,id,whole.hierarchy);
    if(t.role==="editor") expect(w.feedback?.map(f=>f.field)).toEqual([undefined,"valid"]);
    if(t.role==="assessor") expect(w.feedback?.map(f=>f.field)).toEqual(["score",undefined]);
    traces.push(w.inputs.map(i=>i.output));
    send(id,value);
  }
  expect(traces).toEqual([[],["idea"],[pass],[pass,'{"valid":false}'],[redo],["idea",redo],["revision"],[pass]]);
  expect(p.state).toBe("completed");
  expect(p.work.accepted.result).toBe("revision");
  expect(feedbackLedger(whole.hierarchy,p).acceptedRound).toBe(2);
  expect(feedbackLedger(whole.hierarchy,p,"review1").acceptedRound).toBe(2);
  expect(feedbackLedger(whole.hierarchy,p,"review2").acceptedRound).toBe(1);
  const map=reach(whole,"review2");
  expect(map.edges.has("review2.accepted>finalCheck")).toBe(true);
  expect(map.edges.has("review2.accepted>accepted")).toBe(false);
  expect(map.edges.has("review2.build1.assessor>accepted")).toBe(false);
});

for (const backend of ["fixture","convex"]) it.skipIf(backend==="convex" && process.env.FABRIC1_LOAD!=="local")(
  "freezes an integer review experiment and rechecks on new, authorized trials in "+backend,async()=>{
    const {repos,owner,other}=await (backend==="convex"?localProvider():convexWorld());
    const runtime={repos,runs:createRunService(repos),now:Date.now};
    const versions=catalog(runtime),jobs=projects(runtime),tests=benchmarks(runtime);
    async function publish(v:Version) {
      const report=await versions.evaluateVersion(owner,v.id,{seed:23,trials:64,rounds:1});
      await versions.review(owner,v.id,"publish",report.id);
      return versions.version(owner,v.id);
    }
    const team=async(id:string)=>publish(await versions.draft(owner,{plan:{name:id,goal,policy,tasks:[task(id)]}}));
    const a=await team("extract"),b=await team("review");
    const f=input(2,false);
    f.feedback.build={version:a.id,input:"extract",output:"extract"};
    f.feedback.review={version:b.id,input:"review",output:"review"};
    const parent=await publish(await versions.feedback(owner,f));
    const spec={name,version:parent.id,output:"accepted",grader:"text",repetitions:1,cutoffs:[77,79,85],
      cases:Array.from({length:8},(_,i)=>({input:"sample "+i,expected:"private "+i}))};
    const suite=await tests.register(owner,spec,"first");
    expect((await tests.register(owner,spec,"first")).id).toBe(suite.id);
    await expect(tests.register(owner,{...spec,cutoffs:[1]},"first")).rejects.toMatchObject({code:"conflict"});
    await expect(tests.proposeDecision(owner,suite.id)).rejects.toMatchObject({code:"conflict"});
    async function finish(key:string,values:string[]){
      for(const [i,result] of values.entries()) {
        const {work}=await jobs.execute(owner,key,{op:"claim",readOnly:true},"claim-"+i);
        expect(JSON.stringify(work)).not.toMatch(/cutoffs|"expected"|reviewRule/);
        const cmd={op:"report",taskId:work!.taskId,attempt:work!.attempt,result,success:true,costMicros:50};
        await jobs.execute(owner,key,cmd,"report-"+i);
      }
    }
    for(const start of [0,4]) {
      const batch=await tests.launch(owner,{benchmark:suite.id,start,count:4,maxCostMicros:suite.maxCostMicros});
      for(const item of batch.items) {
        const answer=spec.cases[item.slot].expected;
        await finish(item.project,[answer,redo,item.slot<3?"miss":answer,pass]);
        if(item.slot===6) {
          const pending=await tests.result(owner,suite.id);
          expect(pending.cutoffs).toBeUndefined();
          expect(JSON.stringify(pending)).not.toMatch(/"pass"|"correct"|private/);
        }
      }
    }
    await expect(tests.proposeDecision(other,suite.id)).rejects.toMatchObject({code:"not_found"});
    const result=await tests.result(owner,suite.id);
    expect(result.cutoffs?.origin).toMatchObject({from:80,value:79,gains:3,losses:0,savedMicros:800});
    expect(JSON.stringify(result)).not.toMatch(/private|note|"score":/);
    const next=await tests.proposeDecision(owner,suite.id);
    expect(next.version).toMatchObject({parent:parent.id,state:"draft",cutoff:result.cutoffs?.origin});
    expect((await tests.proposeDecision(owner,suite.id)).version.id).toBe(next.version.id);
    const v=await versions.version(owner,next.version.id);
    expect(v.hierarchy!.feedback!.accept.value).toBe(79);
    expect(v.hierarchy!.frames).toEqual(parent.hierarchy!.frames);
    await versions.review(owner,v.id,"test",next.evaluation.id,{revision:v.rev,projects:1});
    await expect(jobs.start(owner,v.id,"standard","launch")).rejects.toMatchObject({code:"release_gate"});
    const retry={version:v.id,baseline:parent.id,name:"Validation",output:"accepted",baselineOutput:"accepted",
      repetitions:1,grader:"text",cases:[{input:"new",expected:"fresh"}]};
    const confirm=await tests.register(owner,retry,"second");
    expect(confirm.retestOf).toBe(suite.id);
    expect((await tests.register(owner,retry,"second")).id).toBe(confirm.id);
    const launch={benchmark:confirm.id,start:0,count:2,maxCostMicros:confirm.maxCostMicros};
    const first=await tests.launch(owner,launch);
    expect((await tests.launch(owner,launch)).items).toEqual(first.items);
    await finish(first.items[0].project,["miss",redo]);
    await finish(first.items[1].project,["miss",redo,"fresh",pass]);
    const check=await tests.result(owner,confirm.id);
    expect(check.review).toMatchObject({repeated:0,duplicates:0,signal:"hold",extraCostMicros:-100});
    expect(check.comparison).toMatchObject({gains:0,losses:1});
    expect((await versions.version(owner,v.id)).testing?.started).toEqual(1);
    expect((await versions.version(owner,parent.id)).hierarchy!.feedback!.accept.value).toBe(80);
  },90_000);
