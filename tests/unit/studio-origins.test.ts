import {describe,expect,it} from "vitest";
import {simulate} from "@/domain/dynamics/simulate";
import {assemble} from "@/domain/studio/assemble";
import {evaluate} from "@/domain/studio/evaluate";
import {example} from "@/domain/studio/examples";
import {book,carry,component,constant,flow,outside,stock} from "@/domain/studio/examples/helpers";
import {audit} from "@/domain/studio/boundary/audit";
import {choose} from "@/domain/studio/boundary/catalog";
import {inspectBalance} from "@/domain/studio/boundary/agent";
import {ledgerId,originId,proofFile} from "@/domain/studio/origins/evidence";
import {amount,decompose} from "@/domain/studio/origins/exact";
import {maximize,verify,zero} from "@/domain/studio/origins/flow";
import {expand,traceLimits} from "@/domain/studio/origins/ledger";
import {solve} from "@/domain/studio/origins/solve";

function model(name="water",scope="",first?:number,last?:number,also:string[]=[]){
  const a=assemble(example(name)),q=choose(a,scope);
  const {run}=evaluate(a,{},false,"trace");
  const b=audit(run,q,scope,first,last,also);
  return {a,run,q,b,g:expand(run,q,b)};
}

describe("bounds on marked inventory",()=>{
  it("distinguishes both exact limits from totals and marginal row estimates",()=>{
    const {g}=model();
    const {result:r}=solve(g);
    expect(r.supply).toBe(8880);
    expect(r.demand).toBe(9000);
    expect(r.aggregate[1]).toBe(8880);
    expect(r.minimum).toBeCloseTo(4997.85,7);
    expect(r.maximum).toBeCloseTo(7749.34194623,7);
    expect(r.cuts.maximum.total).toBe(r.maximum);
    expect(r.supply-r.cuts.minimum.total).toBeCloseTo(r.minimum,9);
    for(const x of ["minimum","maximum"] as const){
      expect(r.history[x].at(-1)).toBe(r[x]);
      const v=x==="minimum"?"atMinimum":"atMaximum";
      expect(r.destinations.reduce((s,d)=>s+d[v],0)).toBeCloseTo(r.supply,6);
      expect(r.cuts[x].lines.reduce((s,c)=>s+c.volume,0)).toBeCloseTo(r.cuts[x].total,8);
    }
    const out={keys:["direct/supply","close/source.volume"]};
    const combined=solve(g,undefined,out).result;
    const second=solve(g,undefined,{keys:["close/source.volume"]}).result;
    expect(combined.maximum).toBeLessThan(r.maximum+second.maximum);
    expect(combined.maximum).toBeLessThanOrEqual(r.supply);
    expect(combined.minimum).toBeGreaterThan(r.minimum);
  });

  it("cannot use a later step to supply an earlier shipment",()=>{
    const {g}=model();
    const demand={keys:["direct/supply"],last:480};
    const input={keys:["direct/rain"],first:480};
    const r=solve(g,input,demand).result;
    expect(r).toMatchObject({minimum:0,maximum:0,supply:4440,demand:4200,aggregate:[0,4200]});
    expect(r.cuts.maximum.lines).toHaveLength(0);
    expect(r.history.supply[480]).toBe(0);
    expect(r.history.demand[480]).toBe(4200);
    const earlier=solve(g,{...input,first:240,last:480},demand).result;
    expect(earlier.maximum).toBeCloseTo(1297.8590868,6);
    const full=solve(g,{keys:g.inputs.map(v=>v.key)},demand).result;
    expect(full.minimum).toBeCloseTo(4200,6);
    expect(full.maximum).toBe(4200);
  });

  it("preserves the stock in a delay, even across an interval boundary",()=>{
    const {g}=model("water","",100,240);
    const transit=g.inputs.find(i=>i.key==="open/transfer")!;
    expect(transit.first).toBe(100);
    expect(transit.last).toBe(101);
    const from={keys:[transit.key]};
    const tank=solve(g,from,{keys:["close/source.volume"]}).result;
    expect(tank.maximum).toBe(0);
    const r=solve(g,from,{keys:["direct/supply"]}).result;
    expect(r.supply).toBe(transit.total);
    expect(r.history.supply).toHaveLength(141);
    expect(r.history.supply[1]).toBe(r.supply);
    expect(r.maximum).toBeGreaterThan(0);
    expect(()=>solve(g,{...from,first:101})).toThrow(/No material/);
    expect(()=>solve(g,{...from,last:241})).toThrow(/range/);
    expect(()=>solve(g,{...from,first:99})).toThrow(/range/);
  });

  it("resolves repeated installations and shared stores by physical owner",()=>{
    const cells=model("motors","depot.east",160,320,["depot.west"]);
    const delivery=solve(cells.g);
    expect(delivery.result.nodes).toBe(8*160);
    expect(new Set(cells.g.stores).size).toBe(8);
    expect(cells.g.stores.some(x=>x.startsWith("depot.west."))).toBe(true);
    const bank=model("grid");
    expect(bank.g.stores.filter(x=>x==="energy")).toHaveLength(1);
    expect(bank.g.total>zero).toBe(true);
    expect(solve(bank.g).result.maximum).toBeCloseTo(151.210953,5);
  });

  it("orients a reversed channel and retains direct adjustments in their recorded step",()=>{
    const a=assemble({...book(3,1,"day",component("test","Test","Signed transfers",
      [stock("level","Level",4,"kg"),outside(),constant("rate","Rate",1,"kg/day"),
        flow("net","Net rate","rate * (1 - 2 * pulse(1, 1))","kg/day")],
      carry("outside","net","level"))),method:"euler"});
    const q=choose(a,"");
    const run=simulate(a.root.graph,{traceTransfers:true,impulse:{step:2,changes:{level:-3}},
      sample:(_t,k)=>({rates:{level:k===2?2:0}})});
    const b=audit(run,q,""),g=expand(run,q,b);
    expect(g.inputs.map(i=>i.key).sort()).toEqual(["add/level","direct/net","open/level"]);
    expect(g.outputs.map(i=>i.key).sort()).toEqual(["close/level","direct/net","remove/level"]);
    expect(solve(g,{keys:["add/level"]},{keys:["remove/level"]}).result).toMatchObject({minimum:0,maximum:0});
    expect(solve(g,{keys:["add/level"]},{keys:["close/level"]}).result).toMatchObject({minimum:2,maximum:2});
    expect(solve(g,{keys:["direct/net"]},{keys:["direct/net"]}).result).toMatchObject({minimum:0,maximum:1});
    expect(g.residualIn+g.residualOut).toBe(zero);
  });

  it("exposes numerical imbalance and refuses negative, untyped or inconsistent stores",()=>{
    const {run,q,b,g}=model("water","",0,10);
    expect(g.residualIn+g.residualOut>zero).toBe(true);
    expect([...g.inputs,...g.outputs].some(v=>v.kind==="numeric")).toBe(false);
    expect(()=>expand(run,{...q,typed:false},b)).toThrow(/declared/);
    expect(()=>expand(run,q,{...b,totals:{...b.totals,consistent:false}})).toThrow(/Reconcile/);
    expect(()=>expand(run,q,{...b,steps:traceLimits.nodes})).toThrow(/Shorten/);
    expect(()=>expand(run,q,{...b,entries:b.entries.map(e=>({...e,low:-1}))})).toThrow(/Negative/);
    // Stale audit paired with a modified simulation must not turn a gap into an input.
    run.series["source.volume"][3]+=1;
    expect(()=>expand(run,q,b)).toThrow(/residuals/);
  });

  it("rejects malformed and overlapping requests and empty or wrong-side selections",()=>{
    const {g}=model("water","",0,4);
    const first=g.outputs[0].key;
    expect(()=>solve(g,{keys:[first]})).toThrow(/keys/);
    expect(()=>solve(g,undefined,{keys:[first,first]})).toThrow(/different/);
    expect(()=>solve(g,{keys:[]})).toThrow(/different/);
    expect(()=>solve(g,undefined,{keys:[first],last:1.1})).toThrow(/range/);
    expect(()=>solve(g,{keys:Array.from({length:65},(_,i)=>String(i))})).toThrow(/64/);
  });

  it("binds the proof to every recorded capacity and canonicalizes a group",async()=>{
    const {a,g}=model("water","",0,6);
    const [first,next]=g.inputs.map(k=>k.key);
    const solution=solve(g,{keys:[first,next]});
    const {result:r}=solution;
    const record=await inspectBalance(a,{balance:{last:6,origin:{from:{keys:[next,first]}}}});
    if(!("ledger" in record))throw new Error("Missing ledger");
    const lr=await ledgerId(g);
    const id=await originId(record.balance,lr,r.input,r.output,solution);
    expect(record).toMatchObject({ledger:lr,id});
    const swapped=solution.marked.slice();
    swapped[swapped.indexOf(1)]=0;
    expect(await originId(record.balance,lr,r.input,r.output,{marked:swapped,goal:solution.goal})).not.toBe(id);
    const text=proofFile(g,solution,id);
    expect(text.split("\n").length).toBe(g.arcs.length+5);
    expect(text).toMatch(/^fabric1\.origins\.v1\nfo_[a-f0-9]{64}\n[\d \n-]+$/);
    expect(()=>proofFile(g,solution,id+"\n0")).toThrow(/ID/);
    g.arcs[g.arcs.length-1].cap+=BigInt(1);
    const changed=await ledgerId(g);
    expect(changed).not.toBe(lr);
    expect(await originId(record.balance,changed,r.input,r.output,solution)).not.toBe(id);
  });

  it("rejects false allocation, objective or cut even when its neighboring witness is feasible",()=>{
    const {g}=model("company");
    const {high,low,marked,goal}=solve(g);
    const check=(b:typeof high)=>verify(g.nodes,g.arcs,marked,goal,b);
    expect(check(high)).toBe(true);
    expect(check({...high,allocation:low.allocation})).toBe(false);
    expect(check({...high,value:high.value+BigInt(1)})).toBe(false);
    const side=high.side.slice();
    side[1]=1;
    expect(check({...high,side})).toBe(false);
    const allocation=high.allocation.slice();
    const i=marked.indexOf(1);
    allocation[i]=zero;
    expect(check({...high,allocation})).toBe(false);
    allocation[i]=g.arcs[i].cap+BigInt(1);
    expect(check({...high,allocation})).toBe(false);
    expect(()=>maximize(g.nodes,g.arcs,marked,goal,{remaining:1})).toThrow(/work limit/);
  });

  it("retains small capacities next to large ones and rounds ties to even",()=>{
    for(const n of [Number.MIN_VALUE,Number.MAX_VALUE,2**-1022,0.1,1e-29,1,511,1200.25,2**17]){
      const p=decompose(n);
      expect(amount(p.n,p.e)).toBe(n);
      expect(amount(-p.n,p.e)).toBe(-n);
    }
    const one=BigInt(1),large=one<<BigInt(1040);
    expect(amount(large+one,-1040)).toBe(1);
    expect(amount((one<<BigInt(53))+one,-53)).toBe(1);
    expect(amount((one<<BigInt(53))+BigInt(3),-53)).toBe(1+2*Number.EPSILON);
    expect(()=>amount(large,1)).toThrow(/range/);
    expect(()=>decompose(Number.NaN)).toThrow(/finite/);
    expect(()=>decompose(-1)).toThrow(/finite/);
    const arcs=[{u:0,v:2,cap:large},{u:0,v:2,cap:one},{u:2,v:1,cap:one},{u:2,v:1,cap:large}];
    const mark=Uint8Array.of(0,1,0,0),objective=Uint8Array.of(0,0,1,0);
    const high=maximize(3,arcs,mark,objective,{remaining:100});
    expect(high.value).toBe(one);
    expect(verify(3,arcs,mark,objective,high)).toBe(true);
  });
});
