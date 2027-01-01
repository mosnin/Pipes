// @vitest-environment node
import { describe, expect, it } from "vitest";
import { simulate, type Impulse } from "@/domain/dynamics/simulate";
import { type Assembly, assemble } from "@/domain/studio/assemble";
import { example } from "@/domain/studio/examples";
import { book, component, stock, read, constant, wire, outside, carry, flow } from "@/domain/studio/examples/helpers";
import { evaluate } from "@/domain/studio/evaluate";
import { at, modes, scan } from "@/domain/studio/response/linear";
import { characterize, responseSteps, runResponse } from "@/domain/studio/response/run";
import { chooseChannel, defaultResponse, planResponse } from "@/domain/studio/response/spec";
import { exportResponse, readResponse, responseBytes, responseCSV } from "@/domain/studio/response/record";
import { responseSummary } from "@/domain/studio/response/agent";

const supply = () => assemble(example("supply"));
const single = () => assemble(book(3, .125, "day", component("filter", "Filter", "Exponential decay",
  [outside(), stock("level","Level",10,"item"), constant("lag","Lag",1,"day"),
    flow("loss","Loss","level / lag","item/day")],
  carry("level","loss","outside"))));
function pair() {
  return assemble(book(2, .125, "day", component("pair", "Pair", "Two persistent levels",
    [stock("a","A",5,"1"), stock("b","B",5,"1"), read("sum","Sum","a + b"),
     read("squared","Energy","(a - 5)^2"), read("product","Product","(a - 5) * (b - 5)"),
     read("silent","No response","a - a"), read("asymmetric","Asymmetric","max(a - 5, 0)")])));
}
function watch(a: Assembly, ...paths:string[]) {
  return {...defaultResponse(a),outputs:paths.map(path => chooseChannel(a,path))};
}

describe("Timed perturbations of visible state", () => {
  it.each([0, 8])("does not smear a boundary change at step %i into pipeline history", step => {
    const a = assemble(book(4,.125,"day",component("root","Pipeline","Pure delay",
      [stock("level","Level",5,"1"), read("seen","Seen","level")],
      [wire("level","seen","Reading","+","information",{order:"pipeline",time:.5})])));
    const run = evaluate(a,{},false,false,undefined,{step,changes:{level:3}}).run;
    expect(run.series.level.slice(0,step)).toEqual(Array(step).fill(5));
    expect(run.series.level.slice(step).every(x=>x===8)).toBe(true);
    expect(run.series.seen.slice(0,step+4)).toEqual(Array(step+4).fill(5));
    expect(run.series.seen.slice(step+4).every(x=>x===8)).toBe(true);
    expect(evaluate(a).run.series.level.every(x=>x===5)).toBe(true);
  });

  it("delivers a discontinuity on the correct decimal sample, even after rounding", () => {
    const a = assemble(book(1,.1,"day",component("root","Pipeline","Decimal delay",
      [stock("level","Level",5,"1"), read("seen","Seen","level")],
      [wire("level","seen","Reading","+","information",{order:"pipeline",time:.4})])));
    for (const fine of [false,true]) {
      const r = evaluate(a,{},fine,false,undefined,{step:fine ? 2 : 1,changes:{level:3}}).run;
      const arrive = fine ? 10 : 5;
      expect(r.series.seen.slice(0,arrive)).toEqual(Array(arrive).fill(5));
      expect(r.series.seen.slice(arrive).every(x=>x===8)).toBe(true);
    }
  });

  it.each([0,1,3])("integrates a material arrival on the right interval after a change at %i", step=>{
    const a=assemble(book(1.5,.1,"day",component("root","Delivery","A fixed transport lag",[
      outside(),stock("level","Release rate",5,"item/day"),flow("delivery","Delivery","level","item/day"),
      stock("received","Received",0,"item")
    ],carry("outside","delivery","received",{order:"pipeline",time:.4}))));
    for(const fine of [false,true]) {
      const r=evaluate(a,{},fine,true,undefined,{step:step*(fine?2:1),changes:{level:3}}).run;
      for(const [k,t] of r.times.entries()) {
        const duration=Math.max(0,t-.1*step);
        const arrived=3*Math.max(0,duration-.4);
        expect(r.series.received[k]).toBeCloseTo(5*t+arrived,11);
        expect(r.transit[k]).toBeCloseTo(2+3*duration-arrived,11);
      }
    }
  });

  it("keeps an information delay's previous state at the time of the shock", () => {
    const a = assemble(book(2,.025,"day",component("root","Inertia","Initial equilibrium",
      [stock("level","Level",5,"1"),read("seen","Seen","level")],
      [wire("level","seen","Reading","+","information",{order:1,time:.5})])));
    const r = evaluate(a,{},false,false,undefined,{step:40,changes:{level:2}}).run;
    expect(r.series.seen[40]).toBe(5);
    expect(r.series.seen[80]).toBeCloseTo(7 - 2*Math.exp(-2), 6);
  });

  it("refuses unknown stock paths, terminal jumps and non-finite quantities", () => {
    const g = single().root.graph;
    const invalid: Impulse[] = [{step:0,changes:{loss:1}},{step:24,changes:{level:1}},{step:-1,changes:{level:1}},
      {step:1.5,changes:{level:1}},{step:0,changes:{level:NaN}},{step:1,changes:{}}];
    for (const impulse of invalid) {
      expect(simulate(g,{impulse})).toMatchObject({ok:false,status:"refused",problems:expect.arrayContaining([expect.objectContaining({code:"impulse"})])});
    }
  });
});

describe("Finite response and replay", () => {
  it("matches the independent analytic propagator of a four-site system at every fine tick", () => {
    const a = supply();
    const r = runResponse(a,defaultResponse(a));
    expect(r.summary).toMatchObject({matched:true,over:true,advisory:[],rank:4,missed:2});
    expect(r.summary.estimated).toBeCloseTo(6.78434778348,6);
    expect(r.summary.isolated).toBeLessThan(r.summary.estimated);
    expect(r.summary.time).toBeCloseTo(4.775,8);
    expect(r.replays[0].settled).toBeCloseTo(12.975,8);
    expect(r.replays[0].last).toBeCloseTo(.00994305817,7);
    expect(r.replays[0].effects[3].signal).toBeCloseTo(64.06212,4);
    expect(r.replays[1].effects[3].signal).toBeCloseTo(-64.06212,4);
    let error = 0;
    r.times.forEach((time,k) => {
      const matrix = at(r.columns,k), t = time-2;
      matrix.forEach((col,i) => col.forEach((v,j) => {
        const order=j-i;
        const exact=order<0?0:Math.exp(-t)*(3*t)**order/[1,1,2,6][order];
        error=Math.max(error,Math.abs(v-exact));
      }));
    });
    expect(error).toBeLessThan(2e-6);
    expect(r.trials).toHaveLength(30);
    expect(r.plan.runs).toBe(r.trials.length);
  });
  it("separates transient amplification from eventual recovery and checks the full dwell", () => {
    const a=single(), spec={...defaultResponse(a),at:0,limit:1.1,band:.1,dwell:.5,probe:1};
    const r=runResponse(a,spec);
    expect(r.plan.runs).toBe(8);
    expect(r.trials).toHaveLength(8);
    expect(r.replays[0]).toMatchObject({recovery:"returned",over:false});
    expect(r.replays[0].last).toBeCloseTo(Math.exp(-3),6);
    const times=[0,1,2,3];
    expect(characterize(times,[2,0,2,.01],spec)).toMatchObject({recovery:"short",firstOver:0});
    expect(characterize(times,[1.1,.1,0,0],spec)).toMatchObject({recovery:"returned",settled:1,over:false});
    expect(characterize(times,[.01,.01,0,0],spec).recovery).toBe("inside");
    expect(characterize(times,[1,0,0,.2],spec).recovery).toBe("outside");
  });
  it("identifies a hidden direction from a rank-deficient observation", () => {
    const a=pair(), r=runResponse(a,watch(a,"sum"));
    expect(r.summary.matched).toBe(false);
    expect(r.summary.rank).toBe(1);
    expect(r.summary.estimated).toBeCloseTo(Math.SQRT2,10);
    expect(r.spectrum[1].vector[0]+r.spectrum[1].vector[1]).toBeCloseTo(0,12);
    expect(r.spectrum[1].gain).toBeCloseTo(0,10);
    expect(runResponse(a,watch(a,"sum","a")).summary.rank).toBe(2);
    const zero=runResponse(a,watch(a,"silent"));
    expect(zero.summary).toMatchObject({rank:0,distinct:false,estimated:0});
    expect(runResponse(a,watch(a,"a","b")).summary.distinct).toBe(false);
  });
  it("retains one-sided, nonlinear and mixed effects even if the central estimate is small", () => {
    const a=pair();
    for(const path of ["squared","asymmetric"]) {
      const spec=watch(a,path);
      const r=runResponse(a,{...spec,inputs:spec.inputs.slice(0,1)});
      expect(r.summary.advisory).toEqual(expect.arrayContaining(["joint","probe"]));
      expect(r.replays[0].peak).toBe(1);
    }
    const mixed=runResponse(a,watch(a,"sum","product"));
    expect(mixed.summary.asymmetry).toBeCloseTo(0,12);
    expect(mixed.replays[0].effects[1].signal).toBeCloseTo(.5,12);
    expect(mixed.summary.advisory).toContain("joint");
  });
  it("finds an interaction with zero first derivatives and lets agents choose a signed mix", async () => {
    const a=pair(), spec=watch(a,"product");
    const base=runResponse(a,spec);
    expect(base.summary).toMatchObject({direction:"equal",rank:0,estimated:0,review:true});
    expect(base.summary.advisory).toContain("joint");
    expect(base.replays[0].effects[0].signal).toBeCloseTo(.5,11);
    const custom={...spec,mix:{b:-4,a:3}};
    const report=runResponse(a,custom);
    expect(report.summary.direction).toBe("custom");
    expect(report.pattern).toEqual([.6,-.8]);
    expect(report.replays[1].effects[0].signal).toBeCloseTo(-.48,11);
    expect(report.predicted.every(x=>x===0)).toBe(true);
    const file=await exportResponse(a,report);
    await expect(responseSummary(a,{response:{view:"effects",spec:custom,expected:file.id}}))
      .resolves.toMatchObject({items:[expect.objectContaining({signal:expect.closeTo(-.48,10)})]});
    for(const mix of [{a:0,b:0},{a:1},{a:1,b:2,c:3},{a:NaN,b:2},"unknown"])
      expect(()=>planResponse(a,{...spec,mix})).toThrow();
    expect(()=>planResponse(a,{...spec,inputs:spec.inputs.slice(1),mix:{b:1}})).toThrow(/two sources/);
  });
  it("challenges the least visible direction without losing the original local peak", () => {
    const a=pair(), spec=watch(a,"sum","product");
    const r=runResponse(a,{...spec,mix:"least-visible"});
    expect(r.summary).toMatchObject({rank:1,direction:"least-visible",review:true});
    expect(r.summary.estimated).toBeCloseTo(Math.SQRT2,10);
    expect(r.replays[0].effects[0].signal).toBeCloseTo(0,12);
    expect(r.replays[0].effects[1].signal).toBeCloseTo(-.5,12);
    expect(r.predicted.every(x=>x<1e-9)).toBe(true);
    expect(r.summary.joint).toBeCloseTo(.5,10);
    expect(r.strongest).not.toEqual(r.pattern);
  });
  it("checks shared definitions per occurrence, typed units, model time and every cost bound", () => {
    const a=supply(),s=defaultResponse(a),[x]=s.inputs;
    for(const input of [{at:.133},{at:16},{dwell:16},{settings:{absent:1}},{timeUnit:"year"},
      {inputs:[x,x]}, {inputs:[{...x,scale:0}]}, {outputs:[{...x,unit:"1"}]}, {inputs:[{...x,path:"market.store.net"}]},
      {outputs:[{...x,path:"market.store.target"}]}, {inputs:[]}, {outputs:[{...x,path:"nowhere"}]},
      {outputs:[x,x]}, {band:2}, {probe:0}, {tolerance:1}, {extra:"invalid"}, {exercise:"unknown"}])
      expect(()=>planResponse(a,{...s,...input})).toThrow();
    expect(()=>planResponse({...a,work:9e6},s)).toThrow(/work limit/);
    const negative=runResponse(a,{...s,inputs:[{...x,scale:250}]});
    expect(negative.summary.advisory).toContain("negative");
    const staticOnly=assemble(example("inference"));
    expect(()=>planResponse(staticOnly,defaultResponse(staticOnly))).toThrow(/stock/);
    const random=assemble(book(2,.125,"day",component("root","Random","Step noise",[stock("a","A",0,"1"),read("b","B","a + random(0,1)")])));
    expect(()=>planResponse(random,defaultResponse(random))).toThrow(/random/);
  });
  it("does not silently accept a change in solver or actuator behavior", () => {
    const a=single();
    const coarse=assemble({...a.book,method:"euler",time:{...a.book.time,dt:.5}});
    const s=runResponse(coarse,{...defaultResponse(coarse),at:0});
    expect(s.summary.advisory).toContain("resolution");
    const b=assemble(example("regulated"));
    const r=runResponse(b,defaultResponse(b,"cutout"));
    expect(r.trials.every(x=>x.events)).toBe(true);
  });
  it("warns if rounding a source hides the jump before it reaches any output", () => {
    const a=assemble(book(1,.1,"day",component("root","Cancellation","Probe below the source resolution",[
      stock("level","Inventory",1e12,"item"), constant("target","Target",1e12,"item"), read("diff","Excess","level - target","item")
    ])));
    const spec=watch(a,"diff");
    const r=runResponse(a,{...spec,inputs:[chooseChannel(a,"level",1e-6)]});
    expect(r.summary.advisory).toContain("precision");
    expect(r.summary.rank).toBe(0);
  });
  it("stops between trials without mutating the source", () => {
    const a=pair(), book=JSON.stringify(a.book);
    const steps=responseSteps(a,defaultResponse(a));
    const seen=[];
    for (const completed of steps) { seen.push(completed); if (completed>=4) break; }
    expect(seen).toEqual([0,1,2,3,4]);
    expect(steps.next().done).toBe(true);
    expect(JSON.stringify(a.book)).toBe(book);
  });
  it("replays one version and only exports numeric data under validated column names",async()=>{
    const a=single(), spec=defaultResponse(a), r=runResponse(a,spec);
    const file=await exportResponse(a,r);
    const read=await readResponse(a,JSON.stringify(file));
    expect(await exportResponse(a,runResponse(a,read.spec))).toEqual(file);
    expect(await responseSummary(a,{response:{view:"replay",expected:file.id}})).toEqual(file);
    await expect(readResponse(a,JSON.stringify({...file,spec:{...spec,limit:5}}))).rejects.toThrow(/changed/);
    await expect(readResponse(pair(),JSON.stringify(file))).rejects.toThrow(/exact version/);
    await expect(readResponse(a,"invalid")).rejects.toThrow(/JSON/);
    await expect(readResponse(a," ".repeat(responseBytes+1))).rejects.toThrow(/KiB/);
    await expect(readResponse(a,JSON.stringify({...file,trials:[{}]}))).rejects.toThrow(/replay/);
    const rows=responseCSV(r).trim().split("\r\n");
    expect(rows).toHaveLength(r.times.length+1);
    expect(rows[0]).toContain("plus_change.level");
    expect(rows.slice(1).every(row=>row.split(",").every(v=>Number.isFinite(Number(v))))).toBe(true);
    expect(rows[1].split(",").slice(6).map(Number)).toEqual([1,-1,expect.closeTo(1,9)]);
  });
});

describe("Scaled output modes",()=>{
  it("is stable over repeated directions, sign changes and different magnitudes",()=>{
    for (const scale of [1e-65,1,1e65]) {
      const eig=modes([[5*scale,-4*scale],[-4*scale,5*scale]]);
      expect(eig[0].gain/Math.sqrt(scale)).toBeCloseTo(3,11);
      expect(eig[1].gain/Math.sqrt(scale)).toBeCloseTo(1,11);
      expect(eig[0].vector[0]).toBeCloseTo(Math.SQRT1_2,11);
      expect(eig[0].vector[1]).toBeCloseTo(-Math.SQRT1_2,11);
    }
    expect(()=>modes([[1,2],[2,1]])).toThrow(/matrix/);
    const r=scan([[[1,0,0]],[[0,2,0]]]);
    expect(r.envelope).toEqual([1,2,0]);
    expect(r.prediction).toEqual([[0],[2],[0]]);
    expect(r.mean).toEqual([[.25,0],[0,2]]);
    expect(r.rank).toBe(2);
  });
});
