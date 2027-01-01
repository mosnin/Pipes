import {describe,it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {extract} from "@/domain/studio/composition";
import {example} from "@/domain/studio/examples";
import {book,component,constant,stock,flow,carry,outside} from "@/domain/studio/examples/helpers";
import {type Switching,switchingSchema} from "@/domain/studio/format";
import {decimal,one} from "@/domain/studio/invariance/fraction";
import {analyze} from "@/domain/studio/stability/solve";
import {assess} from "@/domain/studio/switching/assess";
import {checkCycle,Flights,growth,paths,transition} from "@/domain/studio/switching/cycles";
import {checkEnergy} from "@/domain/studio/switching/energy";
import {center,determinant,enclose,eye,flow as exp,fraction,make,Meter,mid,mul,positive,unit} from "@/domain/studio/switching/interval";
import {build} from "@/domain/studio/switching/model";
import {certificate,encode,pin,propose,restore} from "@/domain/studio/switching/record";
import {simulate} from "@/domain/studio/switching/trace";
import {inspectSwitching} from "@/domain/studio/switching/agent";

const dispatch=()=>assemble(example("handoff"));
function policy(hold:number,gain=4):Switching{
  return {modes:example("handoff").switching!.modes.map(m=>({...m,hold,settings:{...m.settings,"east.gain":gain}}))};
}
const matrix=(a:number[][])=>enclose(a.map(row=>row.map(decimal)));
function scalar(){
  return book(10,.1,"h",component("tank","Tank","Signed level",[
    constant("rate","Rate",-1,"1/h"),constant("forcing","Supply",1,"kg/h"),stock("level","Level",0,"kg"),outside(),
    flow("adjust","Move","rate*level+forcing","kg/h")],carry("outside","adjust","level")));
}
const different:Switching={modes:[{id:"a",name:"A",settings:{forcing:1},hold:1,next:["b"]},
  {id:"b",name:"B",settings:{forcing:3},hold:1,next:["a"]}]};

describe("switching certificates",()=>{
  it("finds a periodic loss of stability even though every constant phase settles",()=>{
    const a=dispatch(),fixed=analyze(a);
    expect(fixed.range?.roots).toHaveLength(0);
    expect(fixed.range?.bands[0]).toMatchObject({decaying:4,growing:0});
    const r=assess(a),w=r.witness!;
    expect(r).toMatchObject({outcome:"cycle",scope:"",edges:2,commonOrigin:true});
    const rho=(7+4*Math.sqrt(3))*Math.exp(-2);
    expect(w.bound.kind).toBe("negative");
    if(w.bound.kind==="trace")throw Error();
    expect(w.bound.atOne.hi).toBeLessThan(0n);
    expect(w.bound.lower).toBeLessThan(rho);
    expect(w.bound.upper).toBeGreaterThan(rho);
    expect(w.bound.upper!-w.bound.lower).toBeLessThan(1e-9);
    const f=center(w.p);
    expect(f[0][0]).toBeCloseTo(-15*Math.exp(-2),13);
    expect(f[1][0]).toBeCloseTo(4*Math.exp(-2),13);
    expect(r.floor).toMatchObject({ticks:43,hold:2.15,tight:true,failed:{ticks:42,hold:2.1}});
    expect(r.floor!.failed!.witness.bound.lower).toBeGreaterThan(1.027);
    const t=simulate(build(a),r);
    expect(t.curve.rows).toHaveLength(161);
    expect(t.curve.rows.at(-1)![0]).toBeCloseTo(-25.63820293554,10);
    expect(t.guard!.rows.at(-1)![0]).toBeCloseTo(-.89904964862,10);
    expect(t.guard!.times.at(-1)).toBeCloseTo(21.5,8);
    expect(t.curve.times.at(-1)).toBe(10);
    expect(t.curve.radii.every(t=>t<1e-24)).toBe(true);
  });
  it("proves a common energy on one copy and a clock limit on the other",()=>{
    const a=dispatch();
    const west=assess(a,{scope:"west"}),east=assess(a,{scope:"east"});
    expect(west).toMatchObject({outcome:"common",states:[{owner:"west.backlog"},{owner:"west.pool"}]});
    expect(east.outcome).toBe("cycle");
    expect(extract(a,"east").switching).toBeUndefined();
    expect(assess(a,{plan:policy(0)}).outcome).toBe("cycle");
    expect(assess(a,{plan:policy(0,1.7)}).outcome).toBe("common");
    const p=policy(1);
    p.modes[1].next=[];
    expect(paths(build(a,{plan:p}))).toHaveLength(0);
    expect(assess(a,{plan:p}).outcome).toBe("dwell");
    const r=assess(a,{plan:policy(2.1268)});
    expect(r.outcome).toBe("dwell");
    expect(r.energy!.switches.every(x=>x.every(p=>p.lo>0n))).toBe(true);
    const m=build(a),v=new Flights(m);
    const short=growth(transition(m,[{mode:0,duration:2.126799},{mode:1,duration:2.126799}],v),m.meter);
    expect(short?.lower).toBeGreaterThan(1);
    expect(checkEnergy(m,r.energy!.forms,m.transitions.map(({i,j})=>({i,j,f:v.at(i,one)})))).toBeUndefined();
    expect(checkEnergy(m,[eye(4)])).toBeUndefined();
  });
  it("keeps steady states separate from differences, and finds a nondecaying fixed mode",()=>{
    const a=assemble(scalar());
    const r=assess(a,{plan:different});
    expect(r.commonOrigin).toBe(false);
    expect(r.outcome).toBe("common");
    expect(r.modes.map(m=>String(m.fixed?.x?.[0]))).toEqual(["1","3"]);
    for(const rate of [0,1]){
      const plan=structuredClone(different);
      plan.modes[0].settings.rate=rate;
      const bad=assess(a,{plan});
      expect(bad.outcome).toBe("fixed");
      expect(bad.modes[0].verdict).toBe(rate?"growing":"axis");
      expect(bad.floor).toBeUndefined();
    }
  });
  it("separates an inconclusive search from growth or an energy proof",()=>{
    const a=dispatch(),plan=policy(0,2.4);
    const r=assess(a,{plan});
    expect(r.outcome).toBe("unresolved");
    expect(r.floor?.tight).toBe(false);
    expect(r.witness).toBeUndefined();
    expect(r.energy).toBeUndefined();
    expect(r.floor?.energy.kind).toBe("dwell");
  });
  it("rejects invalid changes of regime, clocks, boundaries and state references",()=>{
    const a=dispatch(),m=build(a);
    const p=structuredClone(m.plan);
    for(const next of [["staff"],["work","work"],["lost"]]){
      p.modes[0].next=next;
      expect(switchingSchema.safeParse(p).success).toBe(false);
    }
    expect(()=>build(a,{scope:"missing"})).toThrow(/boundary/);
    expect(()=>build(a,{plan:policy(1e-9)})).toThrow(/hold/);
    expect(()=>build(a,{plan:different})).toThrow(/constant/);
    expect(()=>checkCycle(m,[{mode:0,duration:.99}])).toThrow(/hold/);
    expect(()=>checkCycle(m,[{mode:0,duration:1},{mode:0,duration:1}])).toThrow(/handoff/);
    const result=assess(a,{scope:"west"});
    expect(()=>simulate(build(a,{scope:"west"}),result,{input:"east.pool.offset"})).toThrow(/inside/);
    expect(()=>simulate(m,result,{amplitude:0})).toThrow(/nonzero/);
  });
  it("encloses signed operations, repeated modes and imaginary growth without declaring the unit circle unsafe",()=>{
    const meter=new Meter(),p=fraction(-1n,3n),q=fraction(5n,7n),v=mul(p,q);
    expect(v.lo*21n<=-5n*unit&&v.hi*21n>=-5n*unit).toBe(true);
    const a=matrix([[-1,3],[0,-1]]);
    for(const h of [.05,1,3,12]){
      const r=center(exp(a,decimal(h),meter));
      expect(r[0][1]).toBeCloseTo(3*h*Math.exp(-h),12);
    }
    expect(positive(matrix([[1,1],[1,1]]))).toBeUndefined();
    expect(positive(matrix([[1,.9999],[.9999,1]]))).toHaveLength(2);
    expect(growth(matrix([[0,-1],[1,0]]),meter)).toBeUndefined();
    expect(growth(matrix([[0,-1.1],[1.1,0]]),meter)).toMatchObject({kind:"trace",power:2});
    const slow=matrix([[0,-1.02,0,0],[1.02,0,0,0],[0,0,.1,0],[0,0,0,.1]]);
    expect(growth(slow,meter)).toMatchObject({kind:"trace",power:64});
    expect(growth(matrix([[1.3,0],[0,1.3]]),meter)?.lower).toBeGreaterThan(1.299);
    expect(growth(matrix([[1.3,0],[0,.95]]),meter)?.kind).toBe("positive");
    const complex=make(7,(i,j)=>fraction(BigInt(i===j?i+1:i<j?0:3),1n));
    expect(mid(determinant(complex,meter))).toBe(5040);
  });
  it("rechecks the policy, version and complete inequalities before saving",async()=>{
    const a=dispatch(),current=assess(a);
    const pin0=await pin(a,current);
    await expect(propose(a,pin0)).rejects.toThrow(/verified/);
    const plan=current.floor!.plan;
    const trial=assess(a,{plan}),file=await pin(a,trial);
    const text=encode(certificate(file,trial));
    const reopened=await restore(a,text);
    expect(reopened.file).toEqual(file);
    const altered=JSON.parse(text);
    altered.analysis.energy.forms[0][0][0].lo="9";
    await expect(restore(a,JSON.stringify(altered))).rejects.toThrow(/changed/);
    await expect(propose(a,{...file,plan:policy(0)})).rejects.toThrow(/Recheck/);
    const b=await propose(a,file);
    expect(b.book.switching).toEqual(plan);
    expect(assess(b).outcome).toBe("dwell");
    await expect(restore(b,text)).rejects.toThrow(/same system/);
    expect(a.book.switching?.modes[0].hold).toBe(1);
  });
  it("requires a pinned, consistent plan to page through agent evidence",async()=>{
    const a=dispatch(),plan=policy(0,1.5);
    const q=await inspectSwitching(a,{plan}) as {expected:string};
    await expect(inspectSwitching(a,{show:"edges",plan})).rejects.toThrow(/expected/);
    const args={expected:q.expected,plan};
    expect(await inspectSwitching(a,{...args,show:"edges"},0,1)).toMatchObject({total:2,next:1});
    expect(await inspectSwitching(a,{...args,show:"matrix"},3,2)).toMatchObject({total:8,next:5});
    expect(await inspectSwitching(a,{...args,show:"samples",step:32,trace:{schedule:[{id:"staff",duration:2},{id:"work",duration:2}]}})).toMatchObject({time:4});
    await expect(inspectSwitching(a,{...args,plan:policy(2.5)})).rejects.toThrow(/changed/);
  });
});
