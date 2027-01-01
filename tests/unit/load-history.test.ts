// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {applySettings} from "@/domain/studio/composition";
import {drift} from "@/domain/studio/examples/drift";
import {rework} from "@/domain/studio/examples/rework";
import {one,zero,Q} from "@/domain/studio/invariance/fraction";
import {study} from "@/domain/studio/propagation/study";
import {div,enclose,intervalKernel,real,times,U} from "@/domain/studio/reach/interval";
import {budget,powers,remainder} from "@/domain/studio/reach/bounds";
import {compress,replay} from "@/domain/studio/reach/replay";
import {solve} from "@/domain/studio/reach/solve";
import {certify,format,preview,reopen,save} from "@/domain/studio/reach/record";
import {inspect} from "@/domain/studio/reach/agent";

const m=()=>assemble(drift());
const search={divisions:64 as const,budget:8};
const within=(a:number,b:number,c:number)=>{
  expect(a).toBeLessThanOrEqual(b);
  expect(b).toBeLessThanOrEqual(c);
};
it("rounds both signs outward, including products crossing zero",()=>{
  const f=new Q(-1n,3n),t=new Q(7n,11n);
  expect(div(-7n,3n)).toBe(-3n);
  const p=enclose(f),q=enclose(t);
  for(const r of [p,q]){
    const z=r===p?f:t;
    expect(real(r.l).cmp(z)).toBeLessThanOrEqual(0);
    expect(real(r.h).cmp(z)).toBeGreaterThanOrEqual(0);
  }
  const a=times([[p,q]],[[p],[q]])[0][0];
  const x=f.times(f).plus(t.times(t));
  expect(real(a.l).cmp(x)).toBeLessThanOrEqual(0);
  expect(real(a.h).cmp(x)).toBeGreaterThanOrEqual(0);
  expect(times([[{l:-2n*U,h:U}]],[[{l:-3n*U,h:2n*U}]])[0][0]).toEqual({l:-4n*U,h:6n*U});
});
it("resolves all four gaps using signed dynamics and proves a varying rate is necessary",()=>{
  const a=m(),first=study(a);
  if(first.mode!=="response")throw Error("Missing absolute comparison");
  expect(first.env.open).toEqual([0,1,2,3]);
  const p=solve(a),s=p.states[0];
  expect(p.status).toBe("breach");
  expect(p.changing).toEqual([0]);
  expect(p.fixedStatus).toBe("within");
  expect(p.tail).toBe(true);
  expect(p.states.map(s=>s.status)).toEqual(["breach","within","within","within"]);
  expect(s.safeUntil?.toString()).toBe("15/4");
  expect(s.hitBy?.toString()).toBe("61/16");
  expect(p.path.steps).toEqual([{begin:0,end:11,signs:"-000"},{begin:11,end:61,signs:"+000"}]);
  expect(p.path.final[0].low.approx()).toBeCloseTo(.82040220440334,13);
  expect(p.path.final[1].low.n).not.toBe(0n);
  expect(p.path.final[2].low.n).toBe(0n);
  expect(p.samples).toHaveLength(65);
  for(const [i,g] of [[0,.5],[2,.75]]){
    const c=Math.PI/(2*g),d=1+g*g;
    within(p.states[i].constant.approx(),(1+g*Math.exp(-c))/d,p.states[i].fixedPeak!.approx());
    within(p.states[i].lower.approx(),(1+g/Math.sinh(c))/d,p.states[i].peak!.approx());
    within(p.states[i+1].lower.approx(),g/d/Math.tanh(c),p.states[i+1].peak!.approx());
  }
});
it("tightens the first crossing interval on refinement and replays a different schedule at the horizon",()=>{
  const a=m();
  const t=solve(a,{refine:2,count:2048}),r=t.states[0];
  within(r.safeUntil!.approx(),3.7556018577499066,r.hitBy!.approx());
  expect(r.hitBy!.minus(r.safeUntil!).approx()).toBeLessThanOrEqual(1/64);
  expect(t.path.at.toString()).toBe("241/64");
  expect(t.path.final[0].low.approx()).toBeCloseTo(.8200710200685852,13);
  const p=solve(a,{stop:"peak"});
  // exp(-t) cos(t/2) changes sign at π, 3π, 5π, 7π and 9π in 32 seconds.
  expect(p.path.steps.map(x=>x.signs)).toEqual(["-000","+000","-000","+000","-000","+000"]);
  expect(p.path.final[0].low.approx()).toBeGreaterThan(.83462);
  expect(p.path.stop).toBe(512);
  expect(p.path.at.cmp(p.horizon)).toBe(0);
  expect(p.path.final[0].low.cmp(p.states[0].upper)).toBeLessThanOrEqual(0);
});
it("can bound a decaying rotation even when no scalar comparison proof exists",()=>{
  const b=assemble(applySettings(m(),{"right.spin":2}));
  expect(study(b).status).toBe("unproved");
  const r=solve(b,{target:3});
  expect(r.tail).toBe(true);
  expect(r.status).toBe("breach");
  expect(r.changing).toEqual([0,3]);
  expect(r.path.final[3].low.approx()).toBeGreaterThan(.55);
  expect(r.path.steps.every(x=>x.signs.startsWith("00"))).toBe(true);
});
it("keeps a finite proof distinct from infinite safety and rejects disjoint or reversed playback segments",()=>{
  const a=assemble(applySettings(m(),{"right.y.decay":0,"right.x.decay":0}));
  const p=solve(a,{count:64,refine:3});
  expect(p.tail).toBe(false);
  expect(p.status).toBe("finite");
  expect(p.states[0].peak).toBeUndefined();
  const k=intervalKernel([[one.neg()]],0),turns=powers(k,64);
  expect(remainder([[{l:U,h:U}]],[0n]).tail).toBeUndefined();
  expect(compress(["-","+","+"],3)).toEqual([{begin:0,end:2,signs:"+"},{begin:2,end:3,signs:"-"}]);
  for(const steps of [[{begin:1,end:2,signs:"+"}],[{begin:0,end:2,signs:"*"}],[{begin:0,end:1,signs:"-"}]]){
    expect(()=>replay(k,turns,[one],steps,2,0)).toThrow(/replay/i);
  }
});
it("retains exact zeros under repeated squaring and a geometric tail on a separate component",()=>{
  const b=drift();
  b.propagation={loads:[{state:"left.x.error",rate:1},{state:"right.y.error",rate:0,limit:0}],options:[]};
  const p=solve(assemble(b),{target:3});
  expect(p.states[3].peak?.cmp(zero)).toBe(0);
  expect(p.status).toBe("within");
  expect(p.path.final[3].high.cmp(zero)).toBe(0);
  expect(p.path.steps).toEqual([{begin:0,end:512,signs:"0000"}]);
  expect(p.contributions.every(x=>x.high.cmp(zero)===0)).toBe(true);
  expect(p.contributions.every(x=>x.low.cmp(zero)===0)).toBe(true);
});
it("stops the grid at budget, proves the first successful fraction and preserves the old source",async()=>{
  const a=m(),base=await certify(a,{search});
  expect(base.run).toMatchObject({stop:"verified",least:true,pick:{tick:2,path:"left.x.decay",value:1.03125}});
  expect(base.run!.rows.map(x=>x.status)).toEqual(["breach","breach","within"]);
  const selection={base:base.source,grid:base.grid,search,expected:base.expected};
  const {proof}=await preview(a,selection);
  expect(proof.status).toBe("within");
  const next=await save(a,{selection,checked:proof.expected});
  expect(next.controls.get("left.x.decay")).toBe(1.03125);
  expect(a.controls.get("left.x.decay")).toBe(1);
  await expect(save(next,{selection,checked:proof.expected})).rejects.toThrow("changed");
  await expect(save(a,{selection,checked:base.expected})).rejects.toThrow("candidate changed");
  const limited=await certify(a,{search:{...search,budget:1}});
  expect(limited.run).toMatchObject({stop:"budget"});
  expect(limited.run?.pick).toBeUndefined();
  const b=drift();
  b.propagation!.loads[0].limit=.82457;
  const open=await certify(assemble(b),{search});
  expect(open.run?.least).toBe(false);
  expect(open.run?.rows[0].status).toBe("open");
},30000);
it("recomputes a signed schedule and refuses changes to timing, direction, proof or model",async()=>{
  const a=m(),grid={count:128,refine:1,target:2,stop:"peak" as const};
  const proof=await certify(a,{grid});
  const f={format,proof,book:a.book,input:{grid}};
  expect((await reopen(JSON.stringify(f))).proof).toEqual(proof);
  for(const change of [
    (d:typeof f)=>d.proof.path.steps[0].end++,
    (d:typeof f)=>d.proof.path.steps[0].signs="0000",
    (d:typeof f)=>d.proof.q="1",
    (d:typeof f)=>d.book.propagation!.loads[1].rate=2,
    (d:typeof f)=>d.input.grid.target=1
  ]){
    const x=structuredClone(f);change(x);
    await expect(reopen(JSON.stringify(x))).rejects.toThrow("changed");
  }
});
it("treats an exact zero limit, a missing limit, a disconnected rate and an unbounded model separately",()=>{
  const b=drift();
  b.propagation={loads:[{state:"left.x.error",rate:1,limit:0}],options:[]};
  const a=assemble(b);
  const p=solve(a);
  expect(p.status).toBe("breach");
  expect(p.states[0].safeUntil?.cmp(zero)).toBe(0);
  expect(p.states[0].hitBy?.cmp(p.step)).toBe(0);
  expect(p.states[1].status).toBe("unrated");
  expect(p.states[3].upper.cmp(zero)).toBe(0);
  const grown=solve(assemble(applySettings(a,{"left.x.decay":-1,"left.y.decay":-1})),{count:64});
  expect(grown.tail).toBe(false);
  expect(grown.states[0].peak).toBeUndefined();
});
it("reproduces positive comparison results, caps cost and binds pages to the correct evidence",async()=>{
  const a=assemble(rework());
  const full=solve(a);
  const compare=study(a);
  if(compare.mode!=="response")throw Error("Expected contraction");
  for(const r of full.states)within(r.lower.approx(),compare.env.bound[r.i].approx(),r.peak!.approx());
  expect(budget(16,512)).toBe(false);
  expect(()=>solve(a,{count:169})).toThrow("powers");
  expect(()=>solve(a,{target:8})).toThrow("target");
  expect(()=>solve(a,{refine:-2})).toThrow("grid");
  const p=await certify(a);
  const open=(show:string)=>inspect(a,{expected:p.expected,show},0,50);
  expect(await open("samples")).toMatchObject({total:65,next:4});
  expect(await open("terms")).toMatchObject({total:5});
  expect(await open("kernel")).toMatchObject({bits:144,order:28});
  await expect(open("forecast")).rejects.toThrow("No verified");
  await expect(inspect(a,{show:"range"})).rejects.toThrow("expected");
  await expect(inspect(a,{grid:{target:2},expected:p.expected})).rejects.toThrow("changed");
});
