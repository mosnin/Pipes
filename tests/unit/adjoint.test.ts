import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {evaluate,measure as readout} from "@/domain/studio/evaluate";
import {book,carry,component,constant,flow,measure,outside,read,stock,wire} from "@/domain/studio/examples/helpers";
import {READINGS,type Book,type Link} from "@/domain/studio/format";
import {adjoint} from "@/domain/studio/adjoint/reverse";
import {choose,goalFor,timeline} from "@/domain/studio/adjoint/selection";
import {limits} from "@/domain/studio/adjoint/tape";

function ramp(method:Book["method"],delay?:Link["delay"]){
  const b=book(4,.125,"s",component("tank","Tank","Material transport with a measured output.",[
    constant("opening","Opening",5,"kg"),constant("velocity","Delivery",2,"kg/s"),
    constant("slope","Rate of increase",.7,"kg/s^2"),
    flow("arrival","Arrival","velocity + slope * time","kg/s"),
    stock("total","Total","opening","kg"),read("gauge","Reading","total","kg"),outside()],
    [...carry("outside","arrival","total",delay),wire("total","gauge",undefined,"+","information",delay)],
    [],[measure("Final inventory","gauge")]));
  b.method=method;
  return b;
}

describe.each(["rk4","euler"] as const)("%s discrete sensitivity",method=>{
  it.each(READINGS)("matches analytic window weights for %s",stat=>{
    const a=assemble(ramp(method)),base=evaluate(a);
    const goal=goalFor(a,base,{together:false,target:{path:"total",reading:stat,from:.99,until:3.01}});
    const g=adjoint(a,base.run,goal);
    // d total / d velocity = t. All samples rise, including in Euler.
    const expected=({end:3,minimum:1,maximum:3,change:2,mean:2,integral:4})[stat];
    const initial=({end:1,minimum:1,maximum:1,change:0,mean:1,integral:2})[stat];
    const opening=g.derivatives.find(x=>x.path==="opening")!;
    expect(opening.initial).toBeCloseTo(initial,11);
    expect(opening.signal.every(x=>x===0)).toBe(true);
    const direction=choose(a,g,{setting:"velocity",together:false}).selected;
    expect(direction.summary.slope).toBeCloseTo(expected,11);
    const time=timeline(direction,base.run.times);
    expect(time.initial).toBe(0);
    expect(time.gap).toBeLessThan(1e-12);
    expect(time.windows).toHaveLength(expected===1?8:stat==="change"?16:24);
    expect(g.audit.maxDifference).toBe(0);
  });
  it.each([1,3,"pipeline"] as const)("reverses material and information transport of order %s",order=>{
    const a=assemble(ramp(method,{order,time:.47}));
    for(const half of [false,true]){
      const run=evaluate(a,{},half).run,goal=a.goals[0],g=adjoint(a,run,goal);
      expect(g.audit.passes).toBeGreaterThan(1);
      expect(g.audit.maxDifference).toBeLessThan(1e-13);
      for(const d of g.derivatives){
        const h=.001;
        const at=(factor:number)=>readout(a,evaluate(a,{[d.path]:d.value+factor*h},half).run,goal).value;
        expect(d.slope).toBeCloseTo((at(1)-at(-1))/(2*h),7);
        expect(d.signal.reduce((a,b)=>a+b,d.initial)).toBeCloseTo(d.slope,10);
        if(d.path==="opening")expect(d.slope).toBeCloseTo(1,10);
        if(d.path==="velocity")expect(d.initial).toBeGreaterThan(0);
      }
    }
  });
  it("uses the first and last sample only once for a zero-length interval",()=>{
    const a=assemble(ramp(method)),base=evaluate(a);
    for(const reading of READINGS){
      const goal=goalFor(a,base,{together:false,target:{path:"total",reading,from:2,until:2}});
      const g=adjoint(a,base.run,goal);
      expect(g.derivatives.find(x=>x.path==="velocity")!.slope)
        .toBeCloseTo(reading==="integral"||reading==="change"?0:2,10);
    }
  });
  it("includes both the opening dependency and negative feedback over later steps",()=>{
    const b=book(4,.125,"s",component("decay","Loss","Decay with parameter dependent opening.",[
      constant("speed","Decay",.3,"1/s"),constant("starting","Starting mass",11,"kg"),
      stock("mass","Mass","starting","kg"),flow("loss","Loss","speed * mass","kg/s"),outside()],
      [...carry("mass","loss","outside"),wire("mass","loss")],[],[measure("Remaining","mass")]));
    b.method=method;
    const a=assemble(b),run=evaluate(a).run,g=adjoint(a,run,a.goals[0]);
    const z=-.3*run.dt,p=method==="rk4"?1+z+z*z/2+z**3/6+z**4/24:1+z;
    const dp=method==="rk4"?1+z+z*z/2+z**3/6:1;
    expect(g.derivatives.find(x=>x.path==="starting")!.initial).toBeCloseTo(p**32,12);
    expect(g.derivatives.find(x=>x.path==="speed")!.slope).toBeCloseTo(-44*p**31*dp,10);
    expect(g.audit.peakSlots).toBeLessThan(g.audit.operations/20);
  });
});

it("replays seeded lazy branches and time gates without extra random draws",()=>{
  const aBook=book(4,.1,"s",component("sensor","Sensor","Random draws in a lazy equation.",[
    constant("scale","Scale",3),constant("wait","Wait",.6,"s"),constant("one","Width",1,"s"),
    read("signal","Signal","if(scale > 0, random(0, scale), random(scale, 0)) + step(random(0, scale), wait) + pulse(wait, one) * scale")],
    [],[],[measure("Average","signal","mean")]));
  for(const sampledForcing of [true,false]){
    const a=assemble({...aBook,sampledForcing}),run=evaluate(a).run,g=adjoint(a,run,a.goals[0]);
    expect(g.notices.map(x=>x.kind).sort()).toEqual(["gate","timing"]);
    expect(g.derivatives.find(x=>x.path==="scale")!.slope).toBeCloseTo(g.reading.value/3,11);
    expect(g.audit.maxDifference).toBe(0);
    expect(run.series.signal).toEqual(evaluate(a).run.series.signal);
  }
});

it("refuses a mismatched trajectory and enforces the reverse history limit",()=>{
  const a=assemble(ramp("rk4")),run=evaluate(a).run;
  run.series.total[22]+=1;
  expect(()=>adjoint(a,run,a.goals[0])).toThrow(/replay disagrees/);
  const original=limits.history;
  try{
    limits.history=2;
    expect(()=>adjoint(a,run,a.goals[0])).toThrow(/history is too large/);
  }finally{limits.history=original;}
});
