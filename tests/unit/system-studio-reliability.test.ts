// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { extract, nest } from "@/domain/studio/composition";
import { blank, example } from "@/domain/studio/examples";
import type { FailureModel } from "@/domain/studio/format";
import { releaseId } from "@/domain/studio/release";
import { inspectFailure } from "@/domain/studio/failure/agent";
import { analyzeFailure } from "@/domain/studio/failure/risk";
import { applyMitigations, firstModel, setFaults } from "@/domain/studio/failure/editor";

const service=()=>assemble(example("inference"));
const empty=()=>assemble(blank("Test stand"));
function batch(n:number,threshold:number,probability=.05):FailureModel {
  const events=Array.from({length:n},(_,i)=>({id:"x"+i,name:"Cause "+i,probability,
    mitigation:{name:"Reserve",cost:1,probability:probability/2}}));
  return {top:"loss",basis:"One operation",events,
    gates:[{id:"loss",name:"Loss",threshold,inputs:events.map(e=>e.id)}]};
}
const build=(m:FailureModel)=>assemble(setFaults(empty(),"",m));

// Independent fault equations. For three independent timeouts the event
// "at least two" is AB + BC + CA - 2 ABC. Identity is counted only once.
function formula(p:number[]) {
  function site(power:number,a:number,b:number,c:number) {
    return power+(1-power)*(a*b+b*c+c*a-2*a*b*c);
  }
  return 1-(1-p[0])*(1-p[1])*(1-site(p[2],p[3],p[4],p[5])*site(p[6],p[7],p[8],p[9]));
}
describe("failure logic across reused systems",()=>{
  it("retains reconvergent common causes, site-local causes and minimal sets",()=>{
    const a=service(),r=analyzeFailure(a);
    expect(r.causes).toHaveLength(10);
    expect(r.causes[1]).toMatchObject({key:"@identity",uses:["east.access","west.access"]});
    expect(r.facts).toMatchObject({omitted:[],dormant:[]});
    expect(r.facts.included).toHaveLength(9);
    expect(r.cuts).toMatchObject({total:"18",smallest:1,sizes:[
      {size:1,count:"2"},{size:2,count:"1"},{size:3,count:"6"},{size:4,count:"9"}
    ]});
    expect(r.risk).toBeCloseTo(formula(r.causes.map(c=>c.current)),14);
    expect(r.success+r.risk).toBeCloseTo(1,14);
    const site=analyzeFailure(a,"east");
    const naive=1-(1-.001)*(1-site.risk**2);
    expect(naive).toBeLessThan(r.limit!);
    expect(r.meets).toBe(false);
    for(const c of r.causes) {
      const yes=analyzeFailure(a,"",{failed:[c.key]});
      const no=analyzeFailure(a,"",{working:[c.key]});
      expect(yes.risk-no.risk).toBeCloseTo(c.importance,14);
      expect(r.risk-no.risk).toBeCloseTo(c.removable,14);
      expect(analyzeFailure(a,"",{mitigated:[c.key]}).risk).toBeCloseTo(r.risk-c.benefit!,14);
    }
  });
  it("checks all 1,024 portfolios independently, including every budget",()=>{
    const a=service(),r=analyzeFailure(a);
    const options=Array.from({length:1024},(_,n)=>{
      let cost=0;
      const q=r.causes.map(({action,current},i)=>{
        if(!(n&(1<<i)))return current;
        cost+=action!.cost;
        return action!.probability;
      });
      return {cost,risk:formula(q)};
    });
    for(let budget=0;budget<=21;budget++) {
      const available=options.filter(v=>v.cost<=budget);
      const min=Math.min(...available.map(o=>o.risk));
      const plan=analyzeFailure(a,"",{budget}).plan!;
      expect(plan.complete).toBe(true);
      expect(plan.tested).toBe(available.length);
      expect(plan.best.risk).toBeCloseTo(min,14);
      expect(plan.best.cost).toBeLessThanOrEqual(budget);
      expect(analyzeFailure(a,"",{mitigated:plan.best.keys}).risk).toBeCloseTo(min,14);
    }
    const choice=analyzeFailure(a,"",{budget:9}).plan!;
    expect(choice).toMatchObject({tested:413,best:{keys:["ingress","@identity"],cost:9}});
    expect(choice.best.risk).toBeLessThan(r.limit!);
    const more=analyzeFailure(a,"",{mitigated:["@identity"],budget:4});
    expect(more.spent).toBe(5);
    expect(more.plan?.best.keys).toEqual(["ingress"]);
  });
  it("conditions on observations and distinguishes a forced outcome from an impossible one",()=>{
    const a=service();
    const blocked=analyzeFailure(a,"",{working:["ingress","@identity","west.power","west.beta.timeout","west.gamma.timeout"]});
    expect(blocked).toMatchObject({risk:0,success:1,cuts:{total:"0",rows:[],smallest:-1}});
    const certain=analyzeFailure(a,"",{failed:["east.power","west.power"]});
    expect(certain).toMatchObject({risk:1,success:0,cuts:{total:"1",rows:[{keys:[],joint:1}],smallest:0}});
    const partial=analyzeFailure(a,"",{failed:["east.power"],working:["@identity"]});
    expect(partial.cuts.rows.map(s=>s.keys)).toEqual([
      ["ingress"],["west.power"],["west.alpha.timeout","west.beta.timeout"],
      ["west.alpha.timeout","west.gamma.timeout"],["west.beta.timeout","west.gamma.timeout"]
    ]);
    expect(partial.causes.find(c=>c.key==="east.beta.timeout")?.removable).toBe(0);
  });
  it("counts distinct votes tied to the same cause but charges one safeguard",()=>{
    const m=batch(3,2);
    m.events[0].shared=m.events[1].shared="grid";
    const r=analyzeFailure(build(m),"",{budget:2});
    expect(r).toMatchObject({risk:.05,cuts:{total:"1",rows:[{keys:["@grid"],joint:.05}]},
      plan:{tested:4,best:{risk:.025,cost:1,keys:["@grid"]}}});
    expect(r.causes[1].importance).toBe(0);
  });
  it("forks only selected paths, reuses other libraries and updates all shared aliases",async()=>{
    const a=service(),prior=await releaseId(a.book);
    const keys=["@identity","east.power","east.alpha.timeout","east.gamma.timeout","west.beta.timeout"];
    const draft=assemble(applyMitigations(a,"",keys));
    expect(await releaseId(a.book)).toBe(prior);
    expect(await releaseId(draft.book)).not.toBe(prior);
    const changed=analyzeFailure(draft);
    expect(changed.risk).toBeCloseTo(analyzeFailure(a,"",{mitigated:keys}).risk,14);
    expect(changed.causes.filter(c=>!c.action).map(c=>c.key)).toEqual(keys);
    expect(changed.causes[1]).toMatchObject({locations:2,current:.0001});
    expect(changed.causes.find(c=>c.key==="west.alpha.timeout")?.current).toBe(.04);
    const standalone=extract(draft,"east");
    expect(analyzeFailure(assemble(standalone)).risk).toBe(analyzeFailure(draft,"east").risk);
    const pair=assemble(nest(assemble(standalone),"",standalone,"spare").book);
    expect(analyzeFailure(pair).facts.omitted).toEqual(["spare"]);
    expect(analyzeFailure(pair,"spare").risk).toBe(analyzeFailure(pair).risk);
  });
  it("keeps draft changes atomic and validates references even in unused branches",()=>{
    const a=service(),before=JSON.stringify(a.book);
    const root=a.root.definition.faults!;
    const bad=(patch:Partial<FailureModel>)=>setFaults(a,"",{...root,...patch});
    expect(()=>bad({top:"missing"})).toThrow(/outcome/);
    expect(()=>bad({basis:"One year"})).toThrow(/same mission/);
    expect(()=>bad({gates:[...root.gates,{id:"cycle",name:"Unused",threshold:1,inputs:["cycle"]}]})).toThrow(/Circular/);
    expect(()=>bad({gates:[...root.gates,{id:"down",name:"Duplicate",threshold:1,inputs:["ingress"]}]})).toThrow(/Duplicate/);
    expect(()=>bad({gates:[...root.gates,{id:"bogus",name:"Stale",threshold:1,inputs:["missing.failure"]}]})).toThrow(/direct subsystem/);
    expect(()=>setFaults(a,"east",null,true)).toThrow(/direct subsystem/);
    const other=structuredClone(a.scopes.get("east")!.definition.faults!);
    other.events[0].probability=.03;
    expect(()=>setFaults(a,"east",other,true)).toThrow(/shared cause/);
    const faulty=batch(2,2);
    faulty.gates[0].inputs[1]="x0";
    expect(()=>build(faulty)).toThrow(/once/);
    expect(()=>build(batch(2,3))).toThrow(/Threshold/);
    expect(()=>build(batch(2,1,1.01))).toThrow();
    expect(()=>build(batch(2,1,0))).toThrow(/lower probability/);
    expect(()=>analyzeFailure(a,"",{working:["ingress"],mitigated:["ingress"]})).toThrow(/unobserved/);
    expect(()=>analyzeFailure(a,"",{working:["ingress"],failed:["ingress"]})).toThrow(/one observed/);
    expect(()=>analyzeFailure(a,"east",{failed:["west.power"]})).toThrow(/outside/);
    expect(()=>analyzeFailure(a,"",{budget:-1})).toThrow(/budget/);
    expect(()=>applyMitigations(a,"",["ingress","ingress"])).toThrow(/distinct/);
    expect(()=>applyMitigations(a,"",["ingress","unknown"])).toThrow(/mitigation/);
    expect(JSON.stringify(a.book)).toBe(before);
  });
  it("supports an empty start, a subsystem output and read-only coverage",()=>{
    const raw=empty(),first=firstModel(raw,"");
    const single=assemble(setFaults(raw,"",first));
    const parent=assemble(nest(empty(),"",single.book,"axle").book);
    const model=firstModel(parent,"");
    expect(model.gates[0].inputs).toEqual(["outage","axle.failure"]);
    const joined=assemble(setFaults(parent,"",model));
    expect(analyzeFailure(joined).risk).toBeCloseTo(.0199,14);
    const flat=assemble(setFaults(joined,"",first));
    expect(inspectFailure(flat,"",{section:"coverage"})).toMatchObject({items:[{omitted:"axle"},{included:""}]});
    expect(inspectFailure(raw,"",{section:"model"})).toEqual({path:"",model:null});
    expect(()=>inspectFailure(raw,"",{})).toThrow(/Define/);
    expect(()=>inspectFailure(joined,"",{section:"options"})).toThrow(/budget/);
    expect(assemble(setFaults(flat,"",null)).root.definition.faults).toBeUndefined();
  });
  it("counts 128 choose 64 exactly and pages by rank without materializing every set",()=>{
    const a=build(batch(128,64));
    const {cuts}=analyzeFailure(a,"",{offset:1_250_000,limit:3});
    expect(cuts).toMatchObject({total:"23951146041928082866135587776380551750",nodes:4160,smallest:64,next:1250003});
    expect(cuts.rows[0].keys).toHaveLength(64);
    expect(new Set(cuts.rows.map(s=>s.keys.join(","))).size).toBe(3);
    expect(analyzeFailure(a,"",{offset:1_250_001,limit:2}).cuts.rows).toEqual(cuts.rows.slice(1));
  });
  it("reports a truncated design search and refuses numerical underflow",()=>{
    const r=analyzeFailure(build(batch(16,1)),"",{budget:16});
    expect(r.plan).toMatchObject({tested:32768,complete:false});
    expect(()=>analyzeFailure(build(batch(4,4,1e-90)))).toThrow(/numeric resolution/);
  });
});
