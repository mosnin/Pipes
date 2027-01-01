import {describe,it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {decimal,one,zero} from "@/domain/studio/invariance/fraction";
import {Budget,interpolate,times,isolate} from "@/domain/studio/stability/integer";
import {inertia,equilibrium} from "@/domain/studio/stability/linear";
import {regions} from "@/domain/studio/stability/range";
import {analyze} from "@/domain/studio/stability/solve";
import {confirm,replay} from "@/domain/studio/stability/trace";
import {certificate,pin,propose,restore} from "@/domain/studio/stability/record";
import {book,component,constant,stock,flow,carry,wire,outside} from "@/domain/studio/examples/helpers";

const matrix=(m:number[][])=>m.map(r=>r.map(decimal));
const dispatch=()=>assemble(example("regulator"));
const plan=(gain:number)=>({settings:{gain},sweep:{path:"gain",lo:0,hi:16}});
describe("feedback stability",()=>{
  it("catches growth that first appears at the parent boundary of two copies",()=>{
    const a=dispatch();
    const report=analyze(a);
    expect(report.selected).toMatchObject({growing:2,decaying:4,axis:0});
    expect(report.tree.map(d=>d.growing)).toEqual([2,0,0,0,0,0,0,0,0]);
    expect(report.subsets.filter(s=>s.minimal).map(s=>s.paths)).toEqual([["east","west"]]);
    expect(report.groups).toHaveLength(2);
    expect(report.range?.roots.map(s=>[String(s.lo),String(s.hi)])).toEqual([["8","8"]]);
    expect(report.range?.bands.map(s=>s.growing)).toEqual([0,2]);
    expect(report.selected.blocks[0].polynomial).toEqual(["1","6","15","30","45","36","11"]);
    expect(analyze(a,plan(6)).selected.decaying).toBe(6);
    expect(analyze(a,plan(8)).selected.axis).toBe(2);
    const partial=analyze(a,{...plan(10),keep:["west"]});
    expect(partial.selected.decaying).toBe(3);
    expect(partial.range?.roots.map(s=>String(s.lo))).toEqual(["16"]);
    expect(analyze(a,{...plan(16),scope:"east"}).selected).toMatchObject({axis:2,growing:0});
    expect(analyze(a,{...plan(0)}).selected.blocks).toHaveLength(6);
    expect(analyze(a,{...plan(-1)}).selected.axis).toBe(1);
    expect(analyze(a,{...plan(-1.1)}).selected.growing).toBe(1);
  });
  it("detects interactions restored by a larger context without assuming monotonicity",()=>{
    const a=assemble(book(12,.05,"h",component("balance","Coupled balance","Feedback between two unequal responses.",
      [{id:"left",name:"Left",kind:"system",ref:"stage"},{id:"right",name:"Right",kind:"system",ref:"stage",settings:{k:-2,u:1}}],
      [wire("left.level","right.signal"),wire("right.level","left.signal")]),
      component("stage","Response","Signed reinforcement or damping.",
        [stock("x","State",0,"item"),constant("y","External",0,"item"),outside(),constant("k","Return",1,"1/h"),
          constant("u","Coupling",-3,"1/h"),flow("change","Rate","k*x+u*y","item/h")],carry("outside","change","x"),
        [{kind:"info_in",id:"signal",name:"Input",binds:"y"},{kind:"info_out",id:"level",name:"Output",binds:"x"}])));
    const r=analyze(a,{});
    expect(r.selected.decaying).toBe(2);
    expect(r.exhaustive).toBe(true);
    expect(r.subsets).toHaveLength(3);
    expect(r.subsets.filter(q=>q.minimal).map(q=>q.paths)).toEqual([["left"]]);
    expect(r.subsets.map(q=>q.growing)).toEqual([1,0,0]);
  });
  it("separates a missed point, two irrational boundaries, a narrow failure and a permanent obstruction",()=>{
    const sweep=(d:number,gap=.1)=>regions(matrix([[-d,-.5+gap],[.5+gap,-d]]),matrix([[0,1],[-1,0]]),zero,one,new Budget());
    const touching=sweep(.1);
    expect(touching.roots.map(r=>String(r.lo))).toEqual(["1/2"]);
    expect(touching.bands.map(r=>r.growing)).toEqual([0,0]);
    const split=sweep(.05);
    expect(split.bands.map(r=>r.growing)).toEqual([0,1,0]);
    for(let i=0;i<2;i++){
      const x=.5+(i?1:-1)*Math.sqrt(.0075);
      expect(split.roots[i].lo.approx()).toBeLessThan(x);
      expect(split.roots[i].hi.approx()).toBeGreaterThan(x);
    }
    expect(sweep(.00000000001,.00000000002).bands.map(r=>r.growing)).toEqual([0,1,0]);
    expect(regions(matrix([[0,1],[-1,0]]),matrix([[0,0],[0,0]]),zero,one,new Budget()))
      .toMatchObject({obstructed:true,bands:[]});
    expect(interpolate([1n,4n,9n])).toEqual([1n,2n,1n]);
    expect(isolate([0n,0n,1n,-2n,1n],new Budget()).map(s=>s.lo)).toEqual([0n,1n]);
    expect(()=>regions([[zero]],[[one]],one,zero,new Budget())).toThrow(/range/);
  });
  it("classifies repeated real, imaginary and zero factors including opposite pairs",()=>{
    let cases=0;
    for(let ng=0;ng<=4;ng++)for(let nd=0;nd<=4;nd++)for(let ni=0;ni<=2;ni++)for(let nz=0;nz<=3;nz++){
      if(ng+nd+ni*2+nz>9||!ng&&!nd&&!ni&&!nz)continue;
      let p=[1n];
      for(let k=0;k<ng;k++)p=times(p,[BigInt(-1-k%2),1n]);
      for(let k=0;k<nd;k++)p=times(p,[BigInt(1+k%2),1n]);
      for(let k=0;k<ni;k++)p=times(p,[BigInt(1+k%2),0n,1n]);
      for(let k=0;k<nz;k++)p=times(p,[0n,1n]);
      const r=inertia([...p].reverse(),new Budget());
      expect([r.decaying,r.growing,r.axis]).toEqual([nd,ng,ni*2+nz]);cases++;
    }
    expect(cases).toBeGreaterThan(180);
  },20_000);
  it("checks both sides against the analytic response and distinguishes amplification from growth",()=>{
    const a=dispatch();
    for(const k of [6,8,10])for(const amplitude of [-1,1]){
      const r=analyze(a,plan(k)),s=replay(a,r,{duration:24,pulses:[{input:"east.queue.offset",amplitude}]});
      expect(s.gap).toBeLessThan(1e-5);
      const u=Math.cbrt(k);
      const v=s.series[0].values;
      let error=0;
      for(let i=0;i<=240;i++){
        const t=i/10;
        const identity=Math.exp(-t);
        const common=(Math.exp((-1-u)*t)+2*Math.exp((-1+u/2)*t)*Math.cos(Math.sqrt(3)*u*t/2))/3;
        error=Math.max(error,Math.abs(v[i]-amplitude*(identity+common)/2));
      }
      expect(error).toBeLessThan(1e-6);
    }
    const b=assemble(example("supply")),r=analyze(b);
    expect(r.selected.decaying).toBe(4);
    expect(replay(b,r).series.some(s=>s.peak>4)).toBe(true);
  });
  it("includes finite lag memories, transit stores, and a distinct constant offset",()=>{
    const a=assemble(book(6,.1,"h",component("cell","Cycle","Include transport inventory and a sampled rate.",[
      stock("a","A",1,"item"),stock("b","B",1,"item"),outside(),
      constant("k","Rate",.6,"1/h"),flow("ship","Ship","k*a","item/h"),
      flow("returning","Return","k*b","item/h"),flow("force","Input","2","item/h")
    ],[...carry("a","ship","b",{order:3,time:2}),...carry("b","returning","a"),
      ...carry("outside","force","a"),wire("b","returning","Measure","+","information",{order:1,time:.7})])));
    const r=analyze(a);
    expect(r.coordinates.filter(c=>c.lag?.type==="material")).toHaveLength(3);
    expect(r.coordinates.filter(c=>c.lag?.type==="information")).toHaveLength(1);
    expect(confirm(a,r)).toBeLessThan(1e-12);
    expect(r.fixed.kind).toBe("none");
    expect(r.selected.axis).toBe(1);
    expect(equilibrium(matrix([[0,1],[0,1]]),[one,one],new Budget())).toMatchObject({kind:"family"});
  });
  it("only keeps an exact point after replay, and catches edits to a certificate",async()=>{
    const a=dispatch(),r=analyze(a,plan(6));
    const file=await pin(a,r);
    const proof=certificate(file,r);
    expect((await restore(a,JSON.stringify(proof))).file).toEqual(file);
    expect((await restore(a,JSON.stringify(file))).file).toEqual(file);
    await expect(restore(a,JSON.stringify({...proof,analysis:{}}))).rejects.toThrow(/changed/);
    const b=await propose(a,file);
    expect(analyze(b).selected.decaying).toBe(6);
    expect(a.controls.get("gain")).toBe(10);
    await expect(restore(b,JSON.stringify(proof))).rejects.toThrow(/same system/);
    await expect(propose(a,{...file,plan:analyze(a,plan(8)).plan})).rejects.toThrow(/Review/);
    for(const spec of [plan(8),plan(10),{...plan(6),scope:"east"},{...plan(6),keep:["west"]}]){
      await expect(propose(a,await pin(a,analyze(a,spec)))).rejects.toThrow(/full system/);
    }
  });
  it("rejects invalid scopes, mixed state products, explicit pipelines and branch switches",()=>{
    expect(()=>analyze(dispatch(),{scope:"south"})).toThrow(/scope/);
    expect(()=>analyze(dispatch(),{keep:["east","east"]})).toThrow(/once/);
    expect(()=>analyze(assemble(example("motors")))).toThrow(/transport/);
    expect(()=>analyze(assemble(example("shifting")))).toThrow(/clamp/);
    const q=example("regulator"),f=q.definitions[2].parts.find(p=>p.id==="adjust");
    if(f?.kind==="flow")f.equation="target*offset/size/tau";
    q.definitions[2].parts.push(constant("size","Normalization",1,"task"));
    expect(()=>analyze(assemble(q))).toThrow(/affine/);
    expect(()=>analyze(dispatch(),{sweep:{path:"east.pool.tau",lo:.5,hi:2}})).toThrow(/fixed nonzero divisor/);
    const a=dispatch(),r=analyze(a);
    expect(()=>replay(a,r,{duration:1e6,pulses:[{input:"east.pool.offset",amplitude:1}]})).toThrow(/horizon/);
    expect(()=>replay(a,r,{duration:1,pulses:[{input:"east.pool.offset",amplitude:0}]})).toThrow(/nonzero/);
  });
});
