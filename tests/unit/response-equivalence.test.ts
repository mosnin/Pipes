import {describe,expect,it} from "vitest";
import {observe} from "@/domain/studio/equivalence/trace";
import {assemble} from "@/domain/studio/assemble";
import {rotatingDispatch} from "@/domain/studio/examples/handoff";
import {decimal,one,zero} from "@/domain/studio/invariance/fraction";
import {analyze} from "@/domain/studio/equivalence/model";
import {compare,path,type Problem} from "@/domain/studio/equivalence/span";
import {checkLinks} from "@/domain/studio/equivalence/proof";

const east="east.backlog.offset",west="west.backlog.offset",pool="east.pool.offset";
const task={settings:{"east.gain":1.5},sources:[east,west],readings:[east,pool,west]};
const system=assemble(rotatingDispatch());
const first=(p:Problem)=>{
  const result=compare(p);
  const proof=result.sheets.map(s=>s.links);
  const replay=checkLinks(p,proof);
  expect(replay.sheets).toEqual(result.sheets);
  return result.sheets[0];
};
describe("Installed disturbance response",()=>{
  it("distinguishes matched isolated desks only after a handoff",()=>{
    const r=analyze(system,task);
    const [a,b]=r.sheets;
    expect(a.results[0].fixed).toEqual([null,null]);
    const i=a.results[0].first!;
    expect(path(a.rows,i)).toEqual([{mode:0,power:1},{mode:1,power:1}]);
    const {left,right}=r.problem.readings[0];
    // d²/ds dt exp(-(s+t)) (1-g² s t) at the origin includes the common decay.
    expect(a.rows[i].vector[left].toString()).toBe("-15");
    expect(a.rows[i].vector[r.left.length+right].toString()).toBe("-5/4");
    expect(a.results[1].fixed[0]).not.toBeNull();
    expect(a.results[1].fixed[1]).toBeNull();
    expect(a.results[2].first).toBeNull();
    expect(b.results.every(c=>c.first===null)).toBe(true);
    expect(analyze(system,{...task,switching:false}).sheets[0].results[0].first).toBeNull();
  });
  it("encloses a physical timeline at the stated floor and accepts longer visits",()=>{
    const r=analyze(system,task);
    const t=observe(r,r.sheets,0,0).trace!;
    expect(t.visits.map(v=>v.duration)).toEqual(["1","1"]);
    expect(t.separated).toBe(true);
    expect(BigInt(t.gap.lo)>0n).toBe(true);
    expect(t.left.mid).toBeCloseTo(-15*Math.exp(-2),12);
    expect(t.right.mid).toBeCloseTo(-1.25*Math.exp(-2),12);
    expect(t.samples.at(-1)?.elapsed).toBe(2);
    expect(t.samples.slice(0,81).every(s=>!s.unresolved&&s.gap===0)).toBe(true);
    expect(observe(r,r.sheets,0,0,[2,3]).trace?.left.mid).toBeCloseTo((1-16*6)*Math.exp(-5),12);
    expect(()=>observe(r,r.sheets,0,0,[1,.9])).toThrow(/hold/);
    expect(()=>observe(r,r.sheets,0,0,[1])).toThrow(/duration/);
    expect(observe(r,r.sheets,1,2).trace?.separated).toBe(false);
  });
  it("requires the intermediate regime and keeps zero derivative handoffs",()=>{
    const input={left:0,right:0},output={left:1,right:1};
    const z=[[zero,zero,zero],[zero,zero,zero],[zero,zero,zero]];
    const p:Problem={sources:[input],readings:[output],modes:[
      {left:[z[0],z[1],[one,zero,zero]],right:z,next:[1]},
      {left:z,right:z,next:[2]},
      {left:[z[0],[zero,zero,one],z[2]],right:z,next:[]}
    ]};
    const s=first(p);
    expect(path(s.rows,s.results[0].first!)).toEqual([{mode:0,power:1},{mode:1,power:0},{mode:2,power:1}]);
    const forged=structuredClone(s.links);
    forged.splice(-1);
    expect(()=>checkLinks(p,[forged])).toThrow(/Missing derivative/i);
    p.modes[1].next=[];
    expect(first(p).results[0].first).toBeNull();
    expect(()=>checkLinks(p,[s.links])).toThrow(/Forbidden/);
    p.modes[0].next=[2];
    expect(first(p).rows[first(p).results[0].first!].changes).toBe(1);
    expect(()=>checkLinks(p,[s.links])).toThrow(/Forbidden|successor/i);
  });
  it("recognizes an exact pole cancellation across models of different sizes",()=>{
    const x={left:0,right:0};
    const p:Problem={sources:[x],readings:[x],modes:[{
      left:[[decimal(-2)]],right:[[decimal(-2),one,one],[one,zero,zero],[one.neg(),zero,zero]],next:[]
    }]};
    const s=first(p);
    expect(s.ranks).toEqual([2]);
    expect(s.results[0].first).toBeNull();
    p.modes[0].right[2][0]=decimal(-1.000000000000001);
    const t=first(p);
    expect(t.rows[t.results[0].first!].order).toBe(2);
    expect(()=>checkLinks(p,[s.links])).toThrow(/Missing derivative/);
    expect(()=>checkLinks(p,[[...t.links,[0,0]]])).toThrow(/Dependent|many/);
    expect(()=>checkLinks(p,[[[0,1]]])).toThrow(/predecessor/);
  });
  it("accepts a private reporting stage, locates a slower pool and checks matched stock names",()=>{
    const install={"east.pool":"metered"};
    const measured=analyze(system,{...task,install,settings:{}});
    expect(measured.left).toHaveLength(4);
    expect(measured.right).toHaveLength(5);
    expect(measured.sheets.every(s=>s.results.every(o=>o.first===null))).toBe(true);
    const same=observe(measured,measured.sheets,0,0).trace!;
    expect(same.gap).toEqual({lo:"0",hi:"0",mid:0});
    expect(same.left).toEqual(same.right);
    expect(same.samples.every(s=>s.left===s.right&&!s.unresolved&&s.gap===0)).toBe(true);
    const other=analyze(system,{...task,install:{"east.pool":"slower"},settings:{}});
    const s=other.sheets[0];
    expect(s.rows[s.results[0].first!].changes).toBe(1);
    expect(s.rows[s.results[1].first!].changes).toBe(0);
    expect(other.sheets[1].results.every(o=>o.first===null)).toBe(true);
    expect(assemble(rotatingDispatch()).book).toEqual(system.book);
    const visible=analyze(system,{sources:[east],readings:[[pool,"east.pool.report.offset"]],install});
    expect(visible.sheets[0].results[0].first).not.toBeNull();
  });
  it("keeps occurrence addresses, units, and regime inputs explicit",()=>{
    expect(()=>analyze(system,{...task,settings:{phase:1}})).toThrow(/regime/);
    expect(()=>analyze(system,{...task,settings:{unlisted:2}})).toThrow(/adjustable/);
    expect(()=>analyze(system,{...task,sources:["west.gain"]})).toThrow(/physical/);
    expect(()=>analyze(system,{...task,readings:[east,[east,east]]})).toThrow(/once/);
    expect(()=>analyze(system,{...task,install:{east:"hidden"}})).toThrow(/registered/);
  });
});
