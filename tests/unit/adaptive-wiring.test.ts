// @vitest-environment node
import {readFileSync} from "node:fs";
import {startupProof} from "@/domain/studio/wiring/startup-lean";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {coolingYard} from "@/domain/studio/examples/cooling-yard";
import {solve,type Option} from "@/domain/studio/wiring/fallback";
import {analyze,exportPlan,identify,initial,lookup,openFile,rotating} from "@/domain/studio/wiring/contingency";
import {inspect} from "@/domain/studio/wiring/agent";
import {certify,draft,exportStudy,save} from "@/domain/studio/wiring/record";

const a=assemble(coolingYard());
const q=rotating(a)!;
const study=certify(a,q);
const spec=initial(q);
const cap={layouts:6,budget:50,priority:"fewest"} as const;
const noise=(tolerance:number)=>({...spec,signals:spec.signals.map(s=>({...s,tolerance}))});

it("prices the information to separate six startup cases even when no single layout works",async()=>{
  const p=await study;
  expect(p.summary).toMatchObject({complete:true,total:36,passes:0});
  const plan=analyze(a,p,spec);
  const {chosen}=plan.result;
  expect(plan.counts).toEqual([2,1,1,2,2,1]);
  expect(plan.required).toEqual(["east.load","north.load"]);
  expect(chosen).toMatchObject({ranks:[14,22,14,35,27,27],cost:2,use:[14,22,27,35]});
  expect(chosen?.loss).toBeCloseTo(9.594690384712015,10);
  expect(plan.result.levels.map(l=>l.lowestCost)).toEqual([null,null,null,2,2,2]);
  expect(analyze(a,p,{...spec,layouts:3}).result).toMatchObject({status:"layouts",least:4,withinBudget:4});
  expect(analyze(a,p,{...spec,budget:1}).result).toMatchObject({status:"budget",cheapest:2,withinBudget:null});
  for(const r of plan.routes){
    const x=lookup(plan,Object.fromEntries(plan.required.map((s,i)=>[s,r.values[i]])));
    expect(x.rank).toBe(r.rank);
    expect(x.cases).toContain(r.case);
    expect(()=>draft(a,p,r.rank)).toThrow(/passing/);
  }
  await expect(save(a,{rank:14,request:q,expected:p.expected,checked:p.source})).rejects.toThrow(/passing/);
});

it("changes the panel for sensor errors, rejects unobserved values and prices optional channels",async()=>{
  const p=await study;
  const plan=analyze(a,p,noise(5));
  expect(plan.required).toEqual(["east.load","west.load"]);
  expect(lookup(plan,{"east.load":19,"west.load":9})).toMatchObject({rank:22,cases:[0,1]});
  expect(lookup(plan,{"east.load":19,"west.load":17})).toEqual({rank:null,cases:[],status:"outside"});
  expect(()=>lookup(plan,{"east.load":19})).toThrow();
  expect(()=>lookup(plan,{"east.load":19,"west.load":9,x:2})).toThrow();
  expect(()=>lookup(plan,{"east.load":NaN,"west.load":9})).toThrow();
  const conflict=analyze(a,p,noise(12));
  expect(conflict.result).toMatchObject({status:"ambiguous",witness:[1,2],chosen:null});
  expect(()=>lookup(conflict,{})).toThrow();
  const paid=analyze(a,p,{...spec,signals:spec.signals.map(s=>({...s,cost:s.path==="north.load"?8:1}))});
  expect(paid.required).toEqual(["east.load","west.load"]);
  for(const signals of [[...spec.signals,spec.signals[0]],[{path:"one.gain",cost:0}],[{path:"east.load",cost:-1}]])
    expect(()=>analyze(a,p,{...spec,signals})).toThrow();
});

it("treats an overlap chain and a three-way conflict as different from pair misses",()=>{
  const rows=[{rank:0,loss:[1,2,null]},{rank:1,loss:[null,0,1]}];
  const channel={cost:0,tolerance:1,values:[0,2,4]};
  const plan=solve(3,rows,[channel],cap);
  expect(plan).toMatchObject({status:"ambiguous",groups:[[0,1,2]],witness:[0,2],confusable:[[1,0],[2,1]]});
  expect(solve(3,[...rows,{rank:2,loss:[1,null,2]}],[channel],cap).witness).toEqual([0,1,2]);
  expect(solve(3,rows,[{...channel,tolerance:.99}],cap).status).toBe("ready");
  expect(solve(3,[rows[0]],[channel],cap)).toMatchObject({status:"uncovered",witness:[2]});
});

it("can trade fewer alternatives for a better worst case and holds missing test evidence",async()=>{
  const options:Option[]=[{rank:4,loss:[-3,6]},{rank:7,loss:[-1,-2]}];
  const sensor={cost:4,values:[0,1]};
  expect(solve(2,options,[sensor],cap).chosen).toEqual({loss:-1,cost:0,inputs:[],use:[7],ranks:[7,7]});
  expect(solve(2,options,[sensor],{...cap,priority:"performance"}).chosen)
    .toEqual({loss:-2,cost:4,inputs:[0],use:[4,7],ranks:[4,7]});
  const p=structuredClone(await study);
  const c=p.candidates.find(v=>v.rank===22)!;
  c.runs[1].fine.tests=0;
  expect(analyze(a,p,spec).result).toMatchObject({status:"uncovered",witness:[1]});
  c.runs[1].fine.tests=4;
  c.status="invalid";
  expect(analyze(a,p,spec).result).toMatchObject({status:"uncovered",witness:[1]});
  expect(()=>solve(2,options,[{...sensor,tolerance:Infinity}],cap)).toThrow();
  expect(()=>solve(2,options,[sensor],{...cap,budget:1.1})).toThrow();
  expect(()=>solve(2,[...options,options[0]],[sensor],cap)).toThrow();
});

it("rechecks model, ranks, measurements and policy settings on import",async()=>{
  const p=await study;
  const plan=analyze(a,p,noise(5));
  const {policy,text}=await exportPlan(a,p,plan);
  expect(policy).toBe((await identify(p,plan)).policy);
  expect((await openFile(text)).report).toEqual(await identify(p,plan));
  expect((await openFile(exportStudy(a,p))).report).toBeUndefined();
  const fake=JSON.parse(text);
  fake.report.plan.routes[0].rank=1;
  await expect(openFile(JSON.stringify(fake))).rejects.toThrow(/replay/);
  const altered=JSON.parse(text);
  altered.study.proof.candidates[0].status="pass";
  await expect(openFile(JSON.stringify(altered))).rejects.toThrow(/replay/);
  const changed=JSON.parse(text);
  changed.report.plan.settings.budget=0;
  await expect(openFile(JSON.stringify(changed))).rejects.toThrow(/replay/);
},30000);

it("routes with the replayed policy and exact evidence, never a free-standing rank",async()=>{
  const p=await study;
  const expected=p.expected;
  const query={example:"rotation",show:"fallback",expected};
  const report=await inspect(a,query);
  expect(report).toMatchObject({status:"ready",least:4,use:[14,22,27,35],external_action_authorized:false});
  if(!("policy" in report))throw Error("No policy");
  const route={...query,policy:report.policy,show:"route",observed:{"east.load":14,"north.load":35}};
  expect(await inspect(a,route)).toMatchObject({status:"matched",rank:14,cases:[0,2],startup_only:true});
  await expect(inspect(a,{...route,settings:noise(1)})).rejects.toThrow(/changed/);
  await expect(inspect(a,{...query,expected:undefined})).rejects.toThrow();
  await expect(inspect(a,{...route,policy:undefined})).rejects.toThrow();
  await expect(inspect(a,{...route,rank:14})).rejects.toThrow();
  const x={...q,limit:1,start:22};
  const limited=await inspect(a,{request:x,expected:(await certify(a,x)).expected,show:"fallback"});
  expect(limited).toMatchObject({status:"uncovered",complete:false,counts:[1,1,0,0,0,0]});
},30000);
it("emits the reviewed finite Lean statements without user strings, including zero readings and missing ranks",async()=>{
  const p=await study;
  const plan=analyze(a,p,noise(.0375));
  const code=startupProof(p,plan);
  expect(code.startsWith(readFileSync("kernels/structure/Startup.lean","utf8"))).toBe(true);
  expect(code).toContain("theorem safeMatch");
  expect(code).not.toMatch(/east|north|west|sorry|axiom|native_decide/);
  const ambiguous=analyze(a,p,noise(12));
  expect(startupProof(p,ambiguous)).toContain("theorem noPlan");
  expect(startupProof(p,analyze(a,p,{...spec,signals:[]}))).toContain("abbrev S := Fin 0");
  expect(()=>startupProof(p,analyze(a,p,{...spec,budget:0}))).toThrow(/conflict/);
  plan.result.chosen!.ranks[0]=1;
  expect(()=>startupProof(p,plan)).toThrow(/pass/);
  expect(analyze(a,p,{...spec,signals:[...spec.signals].reverse()})).toEqual(analyze(a,p,spec));
});
