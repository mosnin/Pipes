// @vitest-environment node
import {describe,it,expect} from "vitest";
import {bits,planner,partition,type Matrix} from "@/domain/studio/decision/policy";
import {loadDecision,session,measurementBytes,exportDecision} from "@/domain/studio/decision/record";
import {commissioning} from "@/domain/studio/decision/bench";
import {assessDecision,decision,analyzeDecision,fromFit,checkDecision} from "@/domain/studio/decision/simulate";
import {position,options,planSummary,commonAction} from "@/domain/studio/decision/review";
import {coolingBench} from "@/domain/studio/calibration/bench";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {study} from "@/domain/studio/study";

const band=(low:number,high:number=low)=>({low,high});
const rack=()=>assemble(example("cooling"));
const run=(spec=commissioning())=>analyzeDecision(decision(rack(),spec));

describe("common decisions under measurement uncertainty",()=>{
  it("treats closed endpoints as possible without silently rounding labels",()=>{
    const test={cost:1,bands:[band(0,1),band(1,2),band(1),band(4,5)]};
    const c=partition(test);
    expect(c.find(x=>x.low===1&&x.high===1)).toEqual({low:1,high:1,closedLow:true,closedHigh:true,remaining:7});
    const p=planner({actions:[1,2,4,8],probes:[test]});
    expect(p.solve(15).cost).toBeUndefined();
    expect(p.observe(15,0,1)).toBe(7);
    expect(p.observe(15,0,1+Number.EPSILON)).toBe(2);
    expect(p.observe(15,0,3)).toBe(0);
    expect(p.split(9,0)).toEqual([
      {low:0,high:1,closedLow:true,closedHigh:true,remaining:1},
      {low:4,high:5,closedLow:true,closedHigh:true,remaining:8}]);
  });
  it("rejects pairwise agreement with no common action, then accepts a distinguishing test",()=>{
    const input={actions:[3,5,6],probes:[{cost:1,bands:[band(0,1),band(0,2),band(1,3)]}]};
    const p=planner(input);
    expect([3,5,6].map(mask=>p.solve(mask).cost)).toEqual([0,0,0]);
    expect(p.solve(7).cost).toBeUndefined();
    expect(p.fixed()).toBeUndefined();
    expect(p.conflict(7)).toEqual({states:7,actions:[3,5,6],reasons:[{probe:0,low:1,high:1}]});
    input.probes.push({cost:2,bands:[band(.2),band(.3),band(.3)]});
    const q=planner(input);
    expect(q.solve(7)).toMatchObject({probe:1,cost:2,steps:1});
    expect(q.fixed()).toEqual({cost:2,probes:[1]});
    expect(q.solve(q.observe(7,1,.3))).toMatchObject({actions:4,cost:0,remaining:6});
  });
  it("permits a blocked test only after its incompatible model is excluded",()=>{
    const p=planner({actions:[1,2,4],probes:[
      {cost:3,bands:[band(0),band(0),band(1)]},{cost:4,bands:[band(0),band(1),null]}]});
    expect(p.costs(7)[1].reason).toBe("blocked");
    expect(()=>p.observe(7,1,.5)).toThrow(/checks/);
    expect(p.solve(7)).toMatchObject({probe:0,cost:7});
    expect(p.fixed()).toBeUndefined();
    expect(p.fixed(3)).toEqual({cost:4,probes:[1]});
    expect(p.solve(3)).toMatchObject({probe:1,cost:4});
  });
  it("checks out-of-range costs, index bounds, empty and non-finite cells",()=>{
    for(const bad of [{actions:[],probes:[]},{actions:[-1],probes:[]},{actions:[1],probes:[{cost:0,bands:[band(1)]}]},
      {actions:[3],probes:[{cost:2,bands:[band(1,-1)]}]},{actions:[3],probes:[{cost:2,bands:[band(NaN)]}]}])
      expect(()=>planner(bad)).toThrow();
    const p=planner({actions:[0,2],probes:[]});
    expect(p.conflict(3)).toMatchObject({states:1,actions:[0]});
    expect(()=>p.solve(0)).toThrow();
    expect(()=>p.solve(4)).toThrow();
  });
  it("retains all actions that work, even if no specific model can be identified",()=>{
    const p=planner({actions:[3,7,15],probes:[]});
    expect(p.solve(7)).toEqual({remaining:7,actions:3,cost:0,steps:0});
    expect(p.fixed()).toEqual({cost:0,probes:[]});
  });
});

describe("simulated rack decisions",()=>{
  it("reproduces the two-branch policy and screens both time steps",()=>{
    const a=run(),p=a.policy,s=position(a);
    expect(a.runs).toBe(56);
    expect(a.matrix.actions).toEqual([1,2,4,8]);
    expect(s.node).toMatchObject({remaining:15,actions:0,probe:0,cost:3,steps:2});
    expect(s.fixed).toEqual({probes:[0,1,2],cost:5});
    expect(s.alternatives.map(v=>v.worst)).toEqual([3,4,4]);
    expect(options(a,15,0).map(v=>v.remaining)).toEqual([8,9,1,4,6,2]);
    expect(position(a,[[0,305]]).node).toMatchObject({probe:2,remaining:6,cost:2});
    expect(position(a,[[0,301.5]]).node).toMatchObject({probe:1,remaining:9,cost:2});
    for(const i of bits(p.initial)){
      const trace:[number,number][]=[];
      let review=position(a,trace);
      while(review.node?.probe!==undefined){
        const test=review.node.probe;
        trace.push([test,a.signals[i][test].fine!]);
        review=position(a,trace);
      }
      expect(review.status).toBe("common");
      expect(review.node?.actions).toBe(1<<i);
      expect(review.spent).toBeLessThanOrEqual(3);
    }
    expect(planSummary(a,s,"table")).toMatchObject({actions:[[0],[1],[2],[3]]});
    expect(commonAction(a,9)).toMatchObject({commit:0,histories:{model_1:{valid:["action_1"]},model_4:{valid:["action_4"]}}});
    expect(JSON.stringify(commonAction(a,9))).not.toContain("loop");
  });
  it("includes closed sensor limits of the independent rack solution at both ends",()=>{
    const a=run();
    for(const [i,row] of a.spec.worlds.entries()) {
      const c=row["rack.body.capacity"],g=row["loop.transfer"];
      for(const [j,probe] of a.spec.tests.entries()) {
        const heat=-20*Math.expm1(-g*probe.at/c);
        const expected=probe.path==="outlet"?293.15+heat/g:heat;
        for(const sign of [-1,1])expect(a.policy.observe(1<<i,j,expected+sign*probe.tolerance)).toBe(1<<i);
      }
    }
  });
  it("holds outside model support, on an insufficient budget and without a resolving test",()=>{
    const d=commissioning(),a=run(d);
    const unexpected=position(a,[[0,303]]);
    expect(unexpected.status).toBe("outside");
    expect(unexpected.spent).toBe(1);
    expect(planSummary(a,unexpected,"next")).not.toHaveProperty("next");
    expect(()=>position(a,[[0,303],[1,1]])).toThrow(/preceding/);
    expect(()=>position(a,[[0,301],[0,301]])).toThrow(/only once/);
    expect(()=>position(a,[[2,19.5],[1,4]])).toThrow(/budget/);
    const limited=run({...d,budget:2});
    expect(position(limited)).toMatchObject({status:"budget",left:2});
    expect(planSummary(limited,position(limited),"next")).not.toHaveProperty("next");
    const poor=run({...d,tests:[d.tests[0]]});
    expect(position(poor)).toMatchObject({status:"unresolved"});
    const conflict=position(poor).conflict!;
    expect(bits(conflict.states)).toHaveLength(2);
    expect(conflict.reasons).toHaveLength(1);
    const shifted=run({...d,maxDrift:0});
    expect(position(shifted).status).toBe("unresolved");
    expect(shifted.matrix.probes.every(t=>t.bands.every(b=>!b))).toBe(true);
  });
  it("holds invalid setups before allocating simulation work",()=>{
    const a=rack(),d=commissioning();
    const check=(patch:object)=>()=>checkDecision(a,{...d,...patch});
    expect(check({timeUnit:"s"})).toThrow(/Time/);
    expect(check({worlds:[{},{"loop.transfer":1.6}]})).toThrow(/distinct/);
    expect(check({actions:[{"loop.transfer":2}]})).toThrow(/separate/);
    expect(check({target:{...d.target,at:.412}})).toThrow(/clock/);
    expect(check({target:{...d.target,unit:"C"}})).toThrow(/unit/);
    expect(check({target:{...d.target,min:d.target.max}})).toThrow(/width/);
    expect(check({actions:[{absent:1}]})).toThrow(/adjustable/);
    expect(check({tests:Array(12).fill(d.tests[0]),actions:Array(12).fill({})})).toThrow(/128/);
  });
  it("recomputes imported trails and separates reproducible simulations from unverified entries",async()=>{
    const a=rack(),data=decision(a,commissioning()),model=3;
    const trace:[number,number][]=[0,1].map(i=>[i,data.signals[model][i].fine!]);
    const bundle=await exportDecision(a,{data,history:trace,synthetic:model});
    const text=JSON.stringify(bundle);
    const parsed=await loadDecision(a,text);
    const result=session(decision(a,parsed.spec),parsed);
    expect(result).toMatchObject({imported:true,history:trace,synthetic:model});
    expect(position(analyzeDecision(data),result.history).node?.actions).toBe(8);
    expect(()=>session(data,{...parsed,synthetic:0})).toThrow(/synthetic/);
    expect(()=>session(data,{...parsed,readings:[]})).toThrow(/synthetic/);
    expect(()=>session(data,{...parsed,spec:{...parsed.spec,budget:7}})).toThrow(/changed/);
    expect(()=>session(data,{...parsed,readings:[[1,3],[1,3]]})).toThrow();
    expect(session(data,{...parsed,synthetic:undefined,readings:[[0,303]]})).toMatchObject({history:[[0,303]]});
    await expect(loadDecision(assemble({...a.book,time:{...a.book.time,stop:3}}),text)).rejects.toThrow(/exact/);
    await expect(loadDecision(a,JSON.stringify({...bundle,actions:[3]}))).rejects.toThrow(/file/);
    await expect(loadDecision(a,"é".repeat(measurementBytes/2+1))).rejects.toThrow(/1.2 MB/);
  });
  it("can stop early without mutating the original model or returning a partial guarantee",()=>{
    const a=rack(),start=JSON.stringify(a.book);
    const work=assessDecision(a,commissioning());
    expect(work.next()).toEqual({value:{index:2,total:56},done:false});
    expect(work.return(undefined as never).done).toBe(true);
    expect(work.next().done).toBe(true);
    expect(JSON.stringify(a.book)).toBe(start);
  });
  it("never silently drops an admissible fit or includes rejected settings",()=>{
    const a=rack(),d=coolingBench();
    const one=study(a,d);
    expect(fromFit(one)).toEqual([{"rack.body.capacity":.8,"loop.transfer":2}]);
    for(const sensor of d.calibration!.channels)sensor.tolerance*=40;
    const many=study(a,d);
    expect(fromFit(many)).toHaveLength(9);
    many.fit!.admissible=[];
    expect(()=>fromFit(many)).toThrow(/exclude/);
  });
});

// Independent small-instance oracle. Enumerate all test sequences and
// integer and half-integer readings instead of sweeping interval endpoints.
it("matches exhaustive test orders and fixed panels on 240 cost and overlap tables",()=>{
  let seed=36;
  const draw=(n:number)=>Math.floor((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32*n);
  for(let j=0;j<240;j++) {
    const n=2+draw(4),m=1+draw(4);
    const input:Matrix={actions:Array.from({length:n},()=>1+draw(7)),probes:Array.from({length:m},()=>({
      cost:1+draw(5),bands:Array.from({length:n},()=>{
        if(!draw(12))return null;
        const k=draw(4);return band(k,k+draw(3));
      })}))};
    const p=planner(input);
    const allowed=(w:number[],i:number)=>w.every(k=>input.probes[i].bands[k]);
    function brute(worlds:number[],remaining:number[],fixed=false):number{
      if([1,2,4].some(b=>worlds.every(k=>(input.actions[k]&b)!==0)))return 0;
      let best=Infinity;
      for(const i of remaining) {
        if(!allowed(worlds,i))continue;
        const rest=remaining.filter(k=>k!==i),probe=input.probes[i];
        let worst=0;
        const seen=new Set<string>();
        for(let t=0;t<=5;t+=.5){
          const match=worlds.filter(j=>probe.bands[j]!.low<=t&&t<=probe.bands[j]!.high);
          if(!match.length || seen.has(match.join(",")))continue;
          seen.add(match.join(","));
          worst=Math.max(worst,brute(match,rest,fixed));
        }
        best=Math.min(best,worst+probe.cost);
        if(fixed)break;
      }
      return best;
    }
    const worlds=bits((1<<n)-1);
    expect(p.solve(p.initial).cost??Infinity).toBe(brute(worlds,bits((1<<m)-1)));
    let best=Infinity;
    for(let panel=0;panel<1<<m;panel++){
      const tests=bits(panel);
      if(tests.every(i=>allowed(worlds,i)) && Number.isFinite(brute(worlds,tests,true)))
        best=Math.min(best,tests.reduce((sum,i)=>sum+input.probes[i].cost,0));
    }
    expect(p.fixed()?.cost??Infinity).toBe(best);
    const conflict=p.conflict(p.initial);
    if(conflict){
      const states=bits(conflict.states);
      expect(brute(states,bits((1<<m)-1))).toBe(Infinity);
      for(const x of states)expect(brute(states.filter(y=>y!==x),bits((1<<m)-1))).toBeLessThan(Infinity);
    }
  }
},35000);
