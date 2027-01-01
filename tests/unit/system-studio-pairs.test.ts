// @vitest-environment node
import { describe, expect, it } from "vitest";
import { bindEquation, parse } from "@/domain/dynamics/expr";
import { assemble } from "@/domain/studio/assemble";
import { analyze } from "@/domain/studio/evaluate";
import { example } from "@/domain/studio/examples";
import { evidence } from "@/domain/studio/evidence";
import { engineFor, summarizeStudy, recheck } from "@/domain/studio/ledger";
import { diagnose } from "@/domain/studio/resolution";
import { snapshot } from "@/domain/studio/release";
import { compareSteps, screening } from "@/domain/studio/pairs";
import { study, studySchema, experiment, type Trial } from "@/domain/studio/study";

const research={paired:true,axes:[{path:"data.capacity",values:[6,7,8]}],validation:[{"lab.base":12}]};
const condition=(r:number,l:number)=>({"primary.motor.armature.r":r,"shaft.load":l});
const bridge={paired:true,exercise:"recurring",axes:[{path:"reverse",values:[1]}],design:[condition(.53,2.25)],validation:[condition(.53,4)]};

describe("Comparisons at both steps",()=>{
  it("preserves lazy branches and nested random streams with or without numeric slots",()=>{
    const f=bindEquation(parse("safediv(skip, 0, random(0,1)) + if(test, random(0,1), skip)"),k=>k==="test" ? 0 : undefined);
    const env={time:0,dt:1,get:()=>{throw Error("An inactive branch ran");},draw:(i:number)=>.25+i*.5,slots:new Float64Array([1])};
    expect(f(env)).toBe(1);
    const order:number[]=[];
    expect(f({...env,draw:(i:number)=>{
      order.push(i);
      if (!i) expect(f(env)).toBe(1);
      return env.draw(i);
    }})).toBe(1);
    expect(order).toEqual([0,1]);
    expect(f(env)).toBe(1);
  });
  it("ranks only on design, reports all pairs and repeats both comparators out of sample",async()=>{
    const a=assemble(example("research")), s=study(a,research);
    const fixed=study(a,{...research,validation:[]});
    expect(s.selected).toBe(fixed.selected);
    expect(screening(s)).toEqual(screening(fixed));
    expect(s.confirmed).toBe(true);
    expect(fixed.confirmed).toBe(false);
    expect(s.trials).toHaveLength(2*(s.candidates.length+2));
    expect(s.trials.filter(x=>x.phase==="finer" && x.scenario===1).map(t=>t.candidate)).toEqual([0,s.selected]);
    expect(s.comparison).toMatchObject({uncertain:[],regressions:[]});
    const packet=await evidence(a,analyze(a),s);
    expect(packet).toMatchObject({format:"fabric1.evidence.v3",paired:{driftLimit:.01,regressions:[],uncertain:[]}});
    expect(packet.protocol).toBeUndefined();
    expect(JSON.stringify(packet)).not.toMatch(/data\.capacity|lab\.base|research|replica/);
    const release=await snapshot(a);
    const {record}=await summarizeStudy("A",release.id,a,s);
    expect(record.engine).toBe("fabric1.dynamics.paired.v1");
    expect((await recheck("A",release,record)).status).toBe("matched");
    record.study.comparison!.regressions.push(0);
    expect((await recheck("A",release,record)).issues).toContain("comparison");
  },30000);
  it("keeps one validation baseline and its replay when it wins the design round",()=>{
    const a=assemble(example("research"));
    const it=experiment(a,{...research,axes:[{path:"data.capacity",values:[12]}]});
    let result=it.next(), end=0;
    while(!result.done) {
      expect(result.value.index).toBeLessThan(result.value.total);
      end=result.value.total;
      result=it.next();
    }
    expect(result.value).toMatchObject({selected:0,confirmed:false});
    expect(result.value.trials.length).toBe(end);
    expect(end).toBe(6);
    expect(engineFor(studySchema.parse({}))).toBe("fabric1.dynamics.v1");
    expect(screening(study(a,{}))).toBeUndefined();
    expect(()=>diagnose(a,study(a,{finer:false}),0)).toThrow(/completed simulations/);
    expect(()=>diagnose(a,result.value as ReturnType<typeof study>,100)).toThrow(/case index/);
  });
  it("exposes a rejected reverse-current excursion and a stable alternative",async()=>{
    const a=assemble(example("regen"));
    const s=study(a,bridge);
    expect(s).toMatchObject({selected:1,confirmed:true,verification:{complete:true,rules:6,sameSequence:true}});
    expect(screening(s)).toMatchObject([{pass:0,total:1,reason:"criteria",first:1},{pass:1,total:1,changed:0}]);
    expect(s.trials[1].breaches.map(i=>a.goals[i].name)).toContain("Primary reverse current");
    expect(s.trials).toHaveLength(8);
    expect(engineFor(s.spec)).toBe("fabric1.hybrid.paired.v1");
    const packet=await evidence(a,analyze(a),s);
    expect(packet).toMatchObject({format:"fabric1.evidence.v3",protocol:{period:.025},paired:{eventLimit:.025}});
    expect(JSON.stringify(packet)).not.toMatch(/motor|armature|current|recurring/);
  },45000);
  it("keeps a numerically unstable baseline and selected case on hold",()=>{
    const a=assemble(example("regen"));
    const s=study(a,{...bridge,validation:[condition(.545,3.42)]});
    expect(s.selected).toBe(1);
    expect(s.confirmed).toBe(false);
    expect(s.comparison?.uncertain).toEqual([0]);
    expect(s.trials.at(-1)?.pair?.reasons).toEqual(["drift","timing"]);
    expect(s.largestDrift).toBeGreaterThan(.025);
    expect(s.verification?.maxShift).toBeCloseTo(.05);
    const original=JSON.stringify(s);
    const check=diagnose(a,s,s.trials.length-1);
    expect(check).toMatchObject({phase:"validation",condition:0,candidate:1,period:.025,fixedSampling:true,
      recordedConfirmation:false,original:{ok:false},samples:3601});
    expect(check.original.firstEvent?.index).toBeGreaterThanOrEqual(0);
    expect(check.refined.drift).toBeLessThan(.01);
    expect(JSON.stringify(s)).toBe(original);
  },45000);
  it("distinguishes missing observations, sequence and timing with a symmetric drift measure",()=>{
    const row=(v:number,time:number):Trial=>({phase:"design",candidate:0,scenario:0,observations:[v],
      passed:0,tested:0,unsafe:0,budgets:0,missing:0,samples:4,breaches:[],negatives:[],cost:0,complete:true,
      reserves:[],events:{steps:[[0,1,time]],active:1,misses:[],violations:0,fired:1,blocked:0}});
    const spec=studySchema.parse({paired:true,exercise:"trip",maxDrift:.5});
    const x=row(1,.1), y=row(2,.2);
    expect(compareSteps(x,y,spec,.1)).toMatchObject({ok:true,drift:.5});
    expect(compareSteps(y,x,spec,.09)).toMatchObject({ok:false,drift:.5,reasons:["timing"]});
    y.events!.steps.push([1,0,.3]);
    expect(compareSteps(x,y,spec,1)).toMatchObject({step:1,reasons:["sequence"]});
    x.error="failed";
    expect(compareSteps(x,y,spec,1).reasons).toEqual(["calculation"]);
  });
  it("checks work before the search, including the second validation comparator",()=>{
    const a=assemble(example("regen"));
    expect(()=>study(a,{...bridge,finer:false})).toThrow(/half-step/);
    expect(()=>study(a,{...bridge,validation:[condition(.53,4),condition(.6,3.5)]})).toThrow(/limit|number of trials/);
  });
});
