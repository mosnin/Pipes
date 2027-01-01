// @vitest-environment node
import {expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {measurementProof,measurementSummary,render} from "@/domain/studio/scale/measurement-proof";
import {assemble} from "@/domain/studio/assemble";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {inspect} from "@/domain/studio/scale/agent";
import {regions} from "@/domain/studio/scale/diagnose";
import {minimum,Limit} from "@/domain/studio/scale/minimum";
import {prepare} from "@/domain/studio/scale/plan";
import {pack,reopen,study,witness} from "@/domain/studio/scale/receipt";

const system=assemble(regionalGrid());
const selectors=[{id:"shift",definition:"yard",count:24,states:["day","day","night","night","night","night"]},
  ...[1,2,3,4].map(i=>({id:"district"+i,definition:"yard",under:"zone"+i,count:6,states:["low","high","high","low","low","high"]}))];
const trace="held",probe={definition:"yard",count:24,path:"east.load",tolerance:2,cost:3};
const request={trace,selectors,panel:{}};
const tested={...request,panel:{probes:[probe]}};
const high="4738381338321616895",low="3790705070657293516";

it("counts all branches once, records exact first IDs and exposes a passing start with identical readings",async()=>{
  const result=await study(system,request);
  const t=result.trace!;
  expect(t.pairs).toBe("17850625");
  expect(t.installed).toHaveLength(24);
  expect(t.cost).toMatchObject({inputs:120,patterns:216});
  expect(t.conditions[0].states[0]).toMatchObject({state:"day",fit:{count:"1",first:"0"},held:{count:"0"}});
  for(const row of t.installed){
    expect(row.loads.slice(0,5).every(v=>v.held.count==="0")).toBe(true);
    expect(row.loads[5].held).toEqual({count:"1",first:high});
  }
  const top=t.readings[0];
  expect(top).toMatchObject({path:"zone1.site1.alpha.west.load",worst:"9062624",ambiguous:"9062624"});
  expect(top.options.map(v=>[v.reading,v.held.count,v.fit.count])).toEqual([
    [9,"0","8788001"],[24,"0","0"],[35,"1","9062624"]]);
  if(t.panel?.status!=="overlap")throw Error("Missing common reading");
  expect(t.panel).toMatchObject({id:high,fit:low,channels:48});
  const proof=measurementProof(result);
  expect(proof).toContain("theorem blind");
  expect(proof).not.toContain("zone1.");
  expect(proof).toContain("count passes = 17850625");
  expect(proof.startsWith(readFileSync("kernels/structure/Measurement.lean","utf8"))).toBe(true);
  for(const item of t.panel.common){
    expect(Math.abs(item.reading-item.fit)).toBeLessThanOrEqual(item.tolerance);
    expect(Math.abs(item.reading-item.target)).toBeLessThanOrEqual(item.tolerance);
  }
  const observed=Object.fromEntries(t.panel.common.map(r=>[r.path,r.reading]));
  const shared=await study(system,{...request,observed});
  expect(shared.trace!.readings).toEqual([]);
  expect(shared.root.held.first).toBe(high);
  expect((await witness(system,shared,low)).flag).toBe("fit");
  expect((await witness(system,shared,high)).flag).toBe("held");
  expect((await reopen(pack(system,result))).report).toEqual(result);
  const forged=JSON.parse(pack(system,result));
  forged.report.trace.readings[0].ambiguous="0";
  await expect(reopen(JSON.stringify(forged))).rejects.toThrow(/counts or inputs/);
},120000);

it("requires one distinguishing measurement per district and rejects the shared endpoint",async()=>{
  const r=await study(system,tested);
  const plan=r.trace?.panel;
  if(plan?.status!=="optimal")throw Error("Expected an optimal panel");
  expect(plan.cost).toBe(12);
  const summary=await measurementSummary(r,true);
  expect(summary).toMatchObject({claim:"minimum_price",nodes:145});
  const source=render(summary.ledger);
  expect(source).toBe(measurementProof(r));
  expect(source).toContain("theorem optimal");
  expect(source).not.toMatch(/\bsorry\b|native_decide|zone[1-4]|#eval|\baxiom\b/);
  const ledger=summary.ledger!;
  expect(()=>render({...ledger,passes:"1"})).toThrow(/population/);
  expect(()=>render({...ledger,target:"1\n#eval"})).toThrow(/certificate/);
  expect(()=>render({...ledger,nodes:[[1,0,0]],root:0})).toThrow(/certificate/);
  expect(()=>render({...ledger,expected:ledger.expected+"\n"})).toThrow(/certificate/);
  if(!("optimum" in ledger))throw Error("Missing proof data");
  const change=(patch:object)=>({...ledger,optimum:{...ledger.optimum,...patch}});
  expect(()=>render(change({cost:11}))).toThrow(/cost/);
  expect(()=>render(change({required:[[1],[1],[1],[1]]}))).toThrow(/cost/);
  expect(()=>render(change({chosen:[1,1,1,1]}))).toThrow(/certificate/);
  expect(()=>render(change({required:[[512]]}))).toThrow(/certificate/);
  expect(plan.selected.map(s=>s.path)).toEqual([1,2,3,4].map(i=>"zone"+i+".site1.alpha.east.load"));
  expect(new Set(plan.selected.map(s=>s.without)).size).toBe(4);
  expect(plan.selected.every(s=>s.proposed&&s.low===7&&s.high===11)).toBe(true);
  for(const item of plan.selected){
    const row=plan.evidence.find(x=>x.fit===item.without)!;
    const paths=row.different.map(i=>plan.candidates[i]);
    expect(paths.filter(p=>plan.selected.some(v=>v.proposed===p.proposed&&v.path===p.path)))
      .toEqual([{path:item.path,proposed:true,cost:3}]);
  }
  const equal=await study(system,{...request,panel:{probes:[{...probe,tolerance:2.5}]}});
  const tie=equal.trace?.panel;
  if(tie?.status!=="overlap")throw Error("Expected touching reading sets");
  expect(tie.fit).toBe(low);
  expect(tie.common.filter(s=>s.proposed).every(s=>s.reading===11.5)).toBe(true);
  const price=await study(system,{...tested,budget:24});
  expect(price.trace!.panel?.status).toBe("no_target");
  await expect(study(system,{...request,panel:{id:"0"}})).rejects.toThrow(/requested outcome/);
  await expect(study(system,{...tested,panel:{probes:[{...probe,count:23}]}})).rejects.toThrow(/installed copies/);
},120000);

it("supports an immutable compact read and pages only the requested signal or comparison",async()=>{
  const grid=assemble(regionalGrid(2,1));
  expect(await inspect(grid,{show:"basis",slot:0},1,1)).toMatchObject({total:3,next:2,items:[["north.load","kwh/hour",null,null,[35,35,35,14,9,19]]]});
  const input={trace,panel:{}};
  const summary=await inspect(grid,{request:input});
  expect(summary).toMatchObject({trace:{pairs:"202275",target:"held",panel:"optimal"},external_action_authorized:false});
  const q={request:input,expected:(summary as {expected:string}).expected};
  expect(await inspect(grid,{...q,show:"diagnosis"},0,1)).toMatchObject({
    next:1,total:8,items:[["zone1.site1.alpha.west.load","84343","57479",1]]});
  expect(await inspect(grid,{...q,show:"loads",slot:1},2,2)).toMatchObject({total:6,next:4,path:"zone1.site1.beta"});
  expect(await inspect(grid,{...q,show:"options",slot:0},0,1)).toMatchObject({total:3,next:1,items:[{reading:9}]});
  expect(await inspect(grid,{...q,show:"panel"})).toMatchObject({status:"optimal",total:1,cost:1,comparisons:1});
  await expect(inspect(grid,{...q,show:"panel",request:{...input,trace:"local"}})).rejects.toThrow(/changed/);
  await expect(inspect(grid,{...q,show:"loads"})).rejects.toThrow(/slot/);
  await expect(inspect(grid,{...q,show:"options",slot:100})).rejects.toThrow(/reading/);
  expect(()=>prepare(grid,{panel:{}})).toThrow(/trace target/);
},120000);

it("serves compact projections of one checked study and never batches changes, ledgers or replays",async()=>{
  const grid=assemble(regionalGrid(2,1));
  const request={trace:"held",panel:{}};
  const include=[{show:"diagnosis",limit:1},{show:"loads",slot:1,offset:2},
    {show:"options",slot:0,limit:1},{show:"panel",limit:1}];
  const data=await inspect(grid,{request,include});
  if(!("included" in data))throw Error("Expected compact projections");
  expect(data.included).toMatchObject([
    {show:"diagnosis",next:1,items:[["zone1.site1.alpha.west.load","84343","57479",1]]},
    {show:"loads",slot:1,offset:2,total:6,next:4,path:"zone1.site1.beta"},
    {show:"options",slot:0,total:3,next:1,items:[{reading:9}]},
    {show:"panel",status:"optimal",total:1,cost:1,comparisons:1}
  ]);
  for(const block of data.included){
    expect(block).not.toHaveProperty("expected");
    expect(block).not.toHaveProperty("source");
  }
  expect(JSON.stringify(data)).not.toMatch(/"circuit"|"ledger"|"book"/);
  await expect(inspect(grid,{request,include,expected:"fx_"+"f".repeat(64)})).rejects.toThrow(/changed/);
  for(const parts of [
    [],[...include,include[0]],[include[0],include[0]],[{show:"options"}],
    [{show:"panel",slot:0}],[{show:"proof",offset:1}],
    [{show:"signals",limit:6},{show:"totals",limit:6},{show:"groups"}],
    ...["preview","replay","basis","ledger","save","panel_ledger"].map(show=>[{show}])
  ])await expect(inspect(grid,{request,include:parts})).rejects.toThrow();
  await expect(inspect(grid,{request,include},1)).rejects.toThrow(/summary/);
  await expect(inspect(grid,{show:"quote",request,include})).rejects.toThrow(/summary/);
},120000);

it("keeps empty and unresolved slices distinct, and counts enormous pair sets as decimal integers",async()=>{
  const all=await study(system,{trace:"miss"});
  expect(all.trace!.pairs).toBe(String((BigInt(all.root.local.count)+BigInt(all.root.held.count))*BigInt(all.root.fit.count)));
  const unlinked=await study(system,{});
  expect(unlinked).not.toHaveProperty("trace");
  expect(unlinked.root).toEqual(all.root);
  const empty=await study(system,{...request,observed:{"zone1.site1.alpha.east.load":1e8}});
  expect(empty.trace).toMatchObject({pairs:"0",focus:{count:"0"},panel:{status:"no_target"}});
  const none=await study(system,{...request,limits:{grid:0}});
  expect(none.trace!.panel?.status).toBe("no_pass");
  const raw=structuredClone(regionalGrid(2,1));
  for(const d of raw.definitions)d.measures=[];
  const blank=await study(assemble(raw),{trace:"unknown",panel:{}});
  expect(blank.trace!.focus.count).toBe("1296");
  expect(blank.trace!.installed[0].loads[1].unknown).toEqual({count:"216",first:"216"});
},120000);

it("treats common endpoints, nested intervals, empty gaps and adjacent representable inputs exactly",()=>{
  expect(regions([{low:0,high:1},{low:1,high:2}],[0,2])).toEqual([
    {reading:0,loads:[0]},{reading:1,loads:[0,1]},{reading:2,loads:[1]}]);
  const {MIN_VALUE:v}=Number;
  expect(regions([{low:0,high:v},{low:0,high:0},{low:v,high:v}],[0,0,v]).map(x=>x.loads))
    .toEqual([[0,1],[0,2]]);
  expect(regions([{low:-v,high:v},{low:-v,high:-v},{low:v,high:v}],[-v,v]).map(x=>x.loads))
    .toEqual([[0,1],[0],[0,2]]);
});

it("agrees with an exhaustive minimum-cost hitting-set search including ties and zero prices",()=>{
  const work={states:0,calls:0,visits:0,branches:0};
  let seed=367;
  const random=(n:number)=>(seed=(seed*48271)%2147483647)%n;
  for(let t=0;t<120;t++){
    const costs=Array.from({length:8},()=>random(5));
    const rules=Array.from({length:1+random(15)},(_,i)=>({mask:BigInt(1+random(255)),fit:BigInt(i)}));
    const result=minimum(rules,costs,work);
    const candidates=Array.from({length:256},(_,i)=>{
      const cols=costs.flatMap((_,j)=>i&(1<<j)?[j]:[]);
      return {mask:BigInt(i),cost:cols.reduce((a,j)=>a+costs[j],0),cols:cols.join("")};
    }).filter(v=>rules.every(r=>r.mask&v.mask)).sort((a,b)=>
      a.cost-b.cost||a.cols.length-b.cols.length||a.cols.localeCompare(b.cols));
    expect(result.mask).toBe(candidates[0].mask);
  }
  expect(()=>minimum([{mask:1n,fit:1n}],[1],{...work,states:65000})).toThrow(Limit);
});
