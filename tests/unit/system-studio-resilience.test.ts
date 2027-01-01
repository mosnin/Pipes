// @vitest-environment node
import { describe, it, expect } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { example } from "@/domain/studio/examples";
import { study, experiment, requested, resiliencePlan, type StudyInput } from "@/domain/studio/study";
import { catalog, experimentId, summarizeStudy, recheck } from "@/domain/studio/ledger";
import { snapshot } from "@/domain/studio/release";
import { diagnose } from "@/domain/studio/resolution";
import { screening } from "@/domain/studio/pairs";
import { displacement } from "@/domain/studio/resilience/spec";
import { evidence } from "@/domain/studio/evidence";
import { evaluate } from "@/domain/studio/evaluate";
import { minimumCover, regressionScreen, screenRequest } from "@/domain/studio/resilience/screen";
import { screenProof } from "@/domain/studio/resilience/proof";
import { supplyPlan, initialSearch } from "@/domain/studio/resilience/seed";
import { envelope } from "@/domain/studio/resilience/run";

const a=assemble(example("supply"));
const base=supplyPlan(a);
const fixed={...base,resilience:{...base.resilience!,challenge:undefined}};
const test=()=>study(a,structuredClone(base));
const pair=(input:StudyInput,resilience:Partial<NonNullable<StudyInput["resilience"]>>)=>
  study(a,{...input,resilience:{...input.resilience!,...resilience}});

describe("Refinement on fixed targets and independent signed disturbances",()=>{
  it("finds a new shock that falsifies the most economical candidate and repeats all five designs",()=>{
    const initial=study(a,fixed);
    expect(initial.selected).toBe(2);
    const original=initial.trials.find(r=>r.candidate===2 && r.phase==="finer" && r.scenario===1)!;
    expect(original.stress?.peak).toBeCloseTo(1.9979,4);
    const plan=resiliencePlan(a,base);
    expect(plan).toMatchObject({runs:118,pairs:29,designs:5,rounds:2,initial:3});
    const s=test();
    expect(s).toMatchObject({selected:3,confirmed:true,safe:true,resilience:{status:"clear",simulations:118}});
    expect(s.trials).toHaveLength(58);
    expect(s.resilience!.history).toMatchObject([
      {candidate:2,counterexample:true,peak:expect.closeTo(2.008179336,7),added:[3,4]},
      {candidate:3,counterexample:false,peak:expect.closeTo(1.820244502,7),added:[]}
    ]);
    const failing=s.trials.find(r=>r.candidate===2 && r.phase==="finer" && r.scenario===3)!;
    expect(failing.stress?.peak).toBeCloseTo(s.resilience!.history[0].peak,10);
    expect(failing.breaches).toEqual([a.goals.length]);
    expect(failing.pair).toMatchObject({ok:false,reasons:["criteria"]});
    expect(screening(s)!.map(x=>x.pass)).toEqual([1,1,3,5,5]);
    expect(s.spec.design.length).toBe(5);
    expect(requested(s).design.length).toBe(3);
    expect(base.resilience!.design).toHaveLength(3);
    expect(s.spec.resilience!.design[3]).toEqual(s.resilience!.history[0].delta);
    expect(s.spec.resilience!.design[4]).toEqual(s.resilience!.history[0].delta.map(x=>-x));
    expect(s.trials.filter(t=>t.phase==="validation").map(t=>t.candidate)).toEqual([0,0,3,3]);
    const diagnostic=diagnose(a,s,s.trials.indexOf(failing));
    expect(diagnostic.refined.reasons).toEqual(["criteria"]);
    expect(diagnostic.breaches).toEqual([a.goals.length]);
  },30000);

  it("leaves the frozen ranking untouched even when the held out disturbances cause failure",()=>{
    const nominal=test();
    const bad=pair(base,{validation:[[0,48,36,0],[0,-48,-36,0]]});
    expect(bad.selected).toBe(nominal.selected);
    expect(bad.resilience?.history).toEqual(nominal.resilience?.history);
    expect(bad.safe).toBe(false);
    expect(bad.confirmed).toBe(false);
    expect(bad.trials.filter(t=>t.phase==="validation" && t.candidate===bad.selected)
      .every(t=>t.stress!.peak>=5 && !t.complete)).toBe(true);
    expect(screening(nominal)).toEqual(screening(bad));
    const noReserve=study(a,{...base,validation:[],resilience:{...base.resilience!,validation:[]}});
    expect(noReserve.selected).toBe(nominal.selected);
    expect(noReserve.confirmed).toBe(false);
  },35000);

  it("does not promote a provisional design after a failed or exhausted search",()=>{
    const last=pair(base,{challenge:{rounds:1}});
    expect(last).toMatchObject({confirmed:false,safe:false,selected:2,resilience:{status:"exhausted",simulations:68}});
    expect(last.resilience!.history[0].counterexample).toBe(true);
    const failed=pair(base,{limit:.5});
    expect(failed.resilience).toMatchObject({status:"infeasible",history:[]});
    expect(failed.confirmed).toBe(false);
    const peak=pair(base,{priority:"peak"});
    expect(peak.selected).toBe(4);
    expect(peak.spec.objective).toEqual({reading:3,direction:"min"});
    expect(requested(peak).objective).toBeUndefined();
    expect(peak.resilience!.history.length).toBe(1);
    expect(peak.resilience!.simulations).toBeLessThan(peak.resilience!.runs);
  },30000);

  it("checks the entire tail, including recovery followed by a late rebound",()=>{
    const s=study(a,fixed).spec.resilience!;
    const values=[2,1,0,.1,0,.3,0];
    const report=envelope({...s,at:0,recoverBy:3,outputs:[{...s.outputs[0],scale:1,target:0}]},
      values.map((_,i)=>i),(_j,k)=>values[k]);
    expect(report.summary).toMatchObject({tail:.3,peak:2,peakAt:0,tailAt:5,within:false,returned:6,last:0});
    expect(report.norm).toEqual(values);
  },10000);

  it("refuses duplicate cases, disguised holdouts, ambiguous scale, an impossible timeline and excessive work",()=>{
    const s=base.resilience!;
    for (const patch of [
      {sources:[s.sources[0],s.sources[0]]}, {sources:[{...s.sources[0],unit:"kWh"}]},
      {outputs:[{...s.outputs[0],unit:"hour"}]}, {outputs:[]}, {limit:.1}, {at:1.001}, {timeUnit:"h"},
      {dwell:10}, {recoverBy:.25},{recoverBy:12.001},{challenge:{rounds:3}},{challenge:{condition:3}},
      {design:[s.design[0]]}, {design:[s.design[0],s.design[0],s.design[2]]},
      {validation:[[0,10,0,0],s.validation![1]]},
      {validation:[[0,0,0,0],s.validation![1]]},
      {validation:[s.design[1].map(x=>-x*10),s.validation![1]]},
      {validation:[s.design[1].map(x=>x*.75),s.validation![1]]},
      {sources:[{...s.sources[0],path:"market.store.call"},...s.sources.slice(1)]},
      {design:[s.design[0],s.design[1],[1,2]]},
    ]) expect(()=>resiliencePlan(a,{...base,resilience:{...s,...patch}})).toThrow();
    for (const patch of [{paired:false},{finer:false},{objective:{reading:0,direction:"max"}},
      {axes:[{path:"unavailable",values:[1]}]}, {axes:[{path:"market.store.gain",values:Array.from({length:32},(_,i)=>i)}]}])
      expect(()=>resiliencePlan(a,{...base,...patch})).toThrow();
    const input=study(a,fixed).spec.resilience!;
    const swapped={...input,sources:[...input.sources].reverse()};
    expect(displacement(input,[1,-2,3,-4],true)).toEqual(displacement(swapped,[8,-6,4,-2],true));
    expect(displacement(input,[1,-2,3,-4],false)).not.toEqual(displacement(input,[-1,2,-3,4],false));
  },11000);

  it("stops before using validation if a generated direction was reserved",()=>{
    const d=test().resilience!.history[0].delta;
    expect(()=>pair(base,{validation:[d.map(x=>x*2),d.map(x=>x*-2)]})).toThrow(/different disturbance/);
  },23000);

  it("yields between simulations for cancellation and never writes to the source",()=>{
    const source=JSON.stringify(a.book);
    const steps=experiment(a,base);
    const counts=[];
    for(const p of steps){
      counts.push(p.index);
      expect(p.total).toBe(118);
      if (p.index>=36) break;
    }
    expect(counts).toHaveLength(37);
    expect(steps.next().done).toBe(true);
    expect(JSON.stringify(a.book)).toBe(source);
  },12000);
});

describe("Resilience evidence lineage",()=>{
  it("pins the initial request, checks the generated probes and detects edited challenge history",async()=>{
    const s=test(), source=await snapshot(a);
    const {record,log}=await summarizeStudy("alpha",source.id,a,s);
    expect(record.engine).toBe("fabric1.resilience.v1");
    expect(record.id).toBe(await experimentId("alpha",source.id,record.engine,requested(s)));
    expect(record.challenge).toEqual({rounds:2,generated:2,status:"clear",families:1,simulations:118});
    expect(catalog([],[log]).experiments[0].coverage).toMatchObject({design:5,reserved:2,reused:0});
    const loaded=JSON.parse(JSON.stringify(record));
    expect(await recheck("alpha",source,loaded)).toMatchObject({status:"matched",cases:58,differences:0});
    expect(await recheck("beta",source,loaded)).toMatchObject({status:"different",issues:["identity"]});
    loaded.study.resilience.history[0].peak=0;
    loaded.study.spec.resilience.design[3][0]=0;
    loaded.challenge.generated=0;
    const wrong=await recheck("alpha",source,loaded);
    expect(wrong.issues).toEqual(expect.arrayContaining(["challenge summary","expanded design","resilience"]));
    expect(wrong.status).toBe("different");
    const probed=pair(fixed,{validation:[[0,10,0,0],[0,-10,0,0]]});
    const exposed=await summarizeStudy("alpha",source.id,a,probed);
    expect(catalog([],[exposed.log,log]).experiments[0].coverage?.seenInDesign).toBe(2);
    const other=pair(base,{validation:[[0,16,12,0],[0,-12,-9,0]]});
    const next=await summarizeStudy("alpha",source.id,a,other);
    const recent=catalog([],[next.log,log]).experiments;
    expect(recent.every(x=>x.coverage?.reused===2)).toBe(true);
  },47000);
});

describe("Regression replay and measurement export",()=>{
  it("minimizes the number of paired cases, accounting for ties and up to 64 candidates",()=>{
    // Greedy covering starts with 15 and needs a third case. The minimum
    // chooses 19 and 44 and covers all six candidates in two cases.
    const minimum=minimumCover([15n,19n,44n,19n],6);
    expect(minimum.cases.map(c=>c.index)).toEqual([1,2]);
    expect(minimum.simulations).toBe(24);
    expect(minimumCover([1n<<63n],64).rejected).toEqual([63]);
    expect(minimumCover([0n,0n],3).cases).toHaveLength(0);
    expect(minimumCover(Array.from({length:8},(_,i)=>1n<<BigInt(i)),8).states).toBe(256);
    expect(()=>minimumCover([4n],2)).toThrow();
    expect(()=>minimumCover([1n,2n],33)).toThrow();
  });

  it("emits a stand-alone Lean proof and a fixed smoke test that cannot authorize a change",()=>{
    const result=test(),screen=regressionScreen(result);
    expect(screen).toMatchObject({simulations:10,original:50,rejected:[0,1,2],masks:["0","3","3","7","7"]});
    expect(screen.cases).toEqual([{index:3,necessary:[0,1,2],rejects:[0,1,2]}]);
    const proof=screenProof(result);
    expect(proof).toContain("def chosen : List Row := [(3,7)]");
    expect(proof).not.toMatch(/market|orders|sorry|native_decide|axiom /);
    const quick=study(a,screenRequest(result));
    expect(quick.confirmed).toBe(false);
    expect(quick.trials).toHaveLength(10);
    expect(quick.spec.validation).toEqual([]);
    expect(quick.resilience?.status).toBe("fixed");
    expect(regressionScreen(quick).rejected).toEqual(screen.rejected);
    expect(()=>regressionScreen({...result,trials:result.trials.filter(x=>x.phase!=="finer")})).toThrow();
  },20000);

  it("exports numbered inputs and checks without system names or source data",async()=>{
    const result=test();
    const file=await evidence(a,evaluate(a),result);
    expect(file.format).toBe("fabric1.evidence.v6");
    expect(file.resilience?.vectors).toHaveLength(7);
    expect(file.resilience?.history[1].replays[0]).toMatchObject({criteria:true,ok:true});
    expect(file.cases).toHaveLength(58);
    expect(file.checks.slice(-2).map(c=>[c.max,c.start])).toEqual([[2,2],[.1,12]]);
    expect(JSON.stringify(file)).not.toMatch(/market|orders|sourcing|supplier|factory|store|item|demand|gain|site/i);
    expect(initialSearch(a)).toEqual(requested(result));
    expect(initialSearch(assemble(example("inference")))).toBeUndefined();
  },20000);
});
