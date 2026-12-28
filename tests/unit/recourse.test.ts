// @vitest-environment node
import {it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {shiftingService} from "@/domain/studio/examples/shifting";
import {decimal} from "@/domain/studio/invariance/fraction";
import {condition} from "@/domain/studio/joint/model";
import {partition,prepare} from "@/domain/studio/recourse/channels";

it("narrows only independent inputs and preserves every operating requirement in every reported case",()=>{
  const s=prepare(assemble(shiftingService()));
  const cells=partition(s.channels);
  expect(cells).toHaveLength(4);
  expect(cells[0].bins[0].hi).toEqual(decimal(.1));
  expect(cells[2].bins[0].lo).toEqual(decimal(-.1));
  const p=condition(s.prepared);
  for(const c of cells){
    const q=condition(s.prepared,new Map(c.bins.map(b=>[b.path,[b.lo,b.hi]])));
    expect(q.spec).toEqual(p.spec);
    expect(q.limits).toEqual(p.limits);
    expect(q.spec.outputs).toHaveLength(4);
  }
  for(const k of ["east.queue.demand","east.queue.waiting","mobile","other"]){
    expect(()=>condition(s.prepared,new Map([[k,[decimal(0),decimal(1)]]]))).toThrow("independent");
  }
  expect(()=>condition(s.prepared,new Map([["shift",[decimal(-3),decimal(1)]]]))).toThrow();
});

// Keep the command vector shared between reports of the same subscribed
// categories. Re-check every omitted inequality in the uncompressed system.
import { execFileSync } from "node:child_process";
import { certified, slack } from "@/domain/studio/joint/simplex";
import { broadcast, decide } from "@/domain/studio/recourse/decide";
import { certificate, pin, propose, restore } from "@/domain/studio/recourse/record";
import { information, search } from "@/domain/studio/recourse/search";
import { study } from "@/domain/studio/joint/study";
import { extract } from "@/domain/studio/composition";

const east="east.queue.local", west="west.queue.local";
const a=assemble(shiftingService());
const source=()=>structuredClone(a.book.recourse!);
const base=search(a);
it("charges each purchased signal once and checks the two lexicographic optima",()=>{
  expect(base.trials.map(t=>t.status==="optimal"&&String(t.total))).toEqual(["2426/25","4397/50","8819/100","11607/140"]);
  expect(base.winner?.key).toBe("s11");
  expect(base.trial.commands).toBe(10);
  expect(String(base.trial.fee)).toBe("21/20");
  expect(base.work.states).toBe(9);
  expect(base.work.queries).toBe(8);
  expect(base.savings!.approx()).toBeCloseTo(14.1328571);
  expect(base.matrix.rules.filter(r=>r.key==="*").map(r=>r.path)).toEqual(["remote","mobile"]);
  const {solution:r,matrix:m}=base;
  if(r.status!=="optimal") throw new Error();
  expect(certified(m.rows,m.objective,r.answer)).toBe(true);
  expect(certified([...m.rows,r.cap],m.mean,r.secondary)).toBe(true);
  for(const tie of [false,true]){
    const proof=certificate(base,tie);
    expect(execFileSync("python3",["scripts/verify-joint.py"],{input:JSON.stringify(proof)}).toString()).toMatch(/optimal/);
  }
  expect(base.decimal?.extra.n).toBeGreaterThanOrEqual(0n);
  expect(base.decimal!.extra.approx()).toBeLessThan(1e-9);
});
it("checks every original corner, compressed constraint and rounded rule for each candidate",()=>{
  for(const {key} of base.trials){
    const s=search(a,undefined,key);
    const env=prepare(a);
    for(const cell of s.solution.cells){
      const p=condition(env.prepared,new Map(cell.bins.map(b=>[b.path,[b.lo,b.hi]])));
      expect(p.rows.every(row=>slack(row,cell.values).n>=0n)).toBe(true);
      if(s.decimal){
        const v=cell.indices.map(i=>decimal(s.decimal!.values[i]));
        expect(p.rows.every(row=>slack(row,v).n>=0n)).toBe(true);
      }
    }
    if(key==="s00") {
      const staticAnswer=study(a).answer;
      expect(staticAnswer.status==="optimal"&&String(staticAnswer.cost)).toBe("2426/25");
    }
  }
});
it("separates infeasibility, no decimal witness and measurement budget exclusions",()=>{
  const b=shiftingService(), limit=b.definitions[0].joint!.limits[1];
  limit.max=28;
  const s=search(assemble(b));
  expect(s.trials.map(t=>t.status)).toEqual(["infeasible","infeasible","infeasible","optimal"]);
  expect(s.savings).toBeUndefined();
  limit.max=27;
  const exact=search(assemble(b));
  expect(exact.solution.status).toBe("optimal");
  expect(exact.decimal).toBeUndefined();
  expect(decide(exact,{control:"remote",hold:0,readings:{}}).decimal).toBeUndefined();
  const budget={...source(),budget:.4};
  const excluded=search(assemble(b),budget);
  expect(excluded.trials.map(t=>t.status)).toEqual(["infeasible","infeasible","over-budget","over-budget"]);
  expect(excluded.winner).toBeUndefined();
  expect(()=>search(a,budget,"s01")).toThrow("budget");
  limit.max=26;
  const conflict=search(assemble(b));
  expect(conflict.solution.answer.status).toBe("infeasible");
  expect(certified(conflict.matrix.rows,conflict.matrix.objective,conflict.solution.answer)).toBe(true);
  expect(conflict.trial.key).toBe("s11");
  expect(execFileSync("python3",["scripts/verify-joint.py"],{input:JSON.stringify(certificate(conflict))}).toString()).toMatch(/infeasible/);
  expect(()=>certificate(conflict,true)).toThrow();
  expect(()=>decide(conflict,{control:"remote",hold:0,readings:{}})).toThrow();
});
it("does not credit inaccessible reports when optimizing a controller",()=>{
  const plan=source();
  plan.signals[0].seenBy=[east];
  plan.signals[1].seenBy=[west];
  const s=search(a,plan,"s11");
  expect(s.matrix.rules).toHaveLength(6);
  expect(s.matrix.rules.filter(r=>r.path===east).map(r=>r.observes)).toEqual([["shift"],["shift"]]);
  expect(s.winner!.total.cmp(base.winner!.total)).toBeGreaterThan(0);
  for(const c of s.solution.cells) for(const d of s.solution.cells) {
    if(c.key[1]===d.key[1]) expect(c.indices[0]).toBe(d.indices[0]);
    if(c.key[2]===d.key[2]) expect(c.indices[1]).toBe(d.indices[1]);
    expect(c.indices.slice(2)).toEqual(d.indices.slice(2));
  }
  expect(decide(s,{control:east,readings:{shift:{value:0,age:0}},hold:0}).key).toBe("0");
  expect(()=>decide(s,{control:west,readings:{shift:{value:0,age:0}},hold:0})).toThrow("subscribed");
});
it("prices the best substitute, including competition or a binding fee budget",()=>{
  const [x,y]=information(base);
  expect(x.alternative).toBe("s01");
  expect(y.alternative).toBe("s10");
  expect(x.loss!.approx()).toBeCloseTo(5.28285714);
  expect(y.loss!.approx()).toBeCloseTo(5.03285714);
  expect(x.boundary!.approx()).toBeCloseTo(5.68285714);
  const capped=search(a,{...source(),budget:1.1});
  expect(information(capped).map(v=>v.boundary!.toString())).toEqual(["9/20","7/10"]);
  const b=shiftingService();
  b.definitions[0].joint!.limits[1].max=28;
  expect(information(search(assemble(b))).every(v=>v.used && !v.alternative && !v.boundary)).toBe(true);
});
it("charges signal cost, respects hard span limits and removes needless subscriptions",()=>{
  const plan=source();
  plan.spans={[east]:0,[west]:0};
  expect(search(a,plan).winner?.key).toBe("s00");
  plan.spans={[east]:1.5};
  const bounded=search(a,plan,"s11");
  for(const c of bounded.solution.cells) for(const d of bounded.solution.cells)
    expect(c.values[0].minus(d.values[0]).cmp(decimal(1.5))).toBeLessThanOrEqual(0);
  const expensive=source();
  expensive.signals[0].fee=100;
  expect(search(a,expensive).winner?.key).toBe("s01");
  const stale=source();
  stale.horizon=21;
  expect(search(a,stale).winner?.key).toBe("s00");
  expect(search(a,{signals:[]}).winner?.key).toBe("s");
});
it("uses lower categories on equality and rejects stale, excessive, missing and private signals",()=>{
  const v={value:0,age:.1}, readings={shift:v,priority:{value:2.05,age:.2}}, hold=.3;
  const x=broadcast(base,readings,hold);
  expect(x.key).toBe("c01");
  expect(x.commands.map(c=>c.key)).toEqual(["01","01","*","*"]);
  expect(x.commands[0].remaining).toEqual(decimal(.3));
  expect(x.commands[2].remaining).toBeUndefined();
  expect(x.commands.every(c=>!c.external_action_authorized)).toBe(true);
  expect(broadcast(base,{shift:{value:-2.05,age:.5},priority:v},0).key).toBe("c00");
  const packet={control:east,readings,hold};
  expect(()=>decide(base,{...packet,hold:.30000000001})).toThrow("Refresh");
  expect(()=>decide(base,{...packet,control:"remote"})).toThrow("subscribed");
  expect(()=>decide(base,{...packet,readings:{shift:v}})).toThrow("Read priority");
  expect(()=>decide(base,{...packet,readings:{...readings,shift:{...v,value:2.051}}})).toThrow("outside");
  expect(()=>broadcast(base,{...readings,extra:v},hold)).toThrow();
  for(const x of [NaN,Infinity,-.001]) {
    expect(()=>decide(base,{...packet,hold:x})).toThrow();
    expect(()=>decide(base,{...packet,readings:{...readings,shift:{...v,age:x}}})).toThrow();
  }
});
it("binds replay and design patches to the original measurements, selected reports, costs and subscriptions",async()=>{
  const p=source();p.budget=.5;
  const s=search(a,p);
  const file=await pin(a,s);
  expect(file.inspect).toBe("s10");
  expect((await restore(a,JSON.stringify(file))).result.trials).toEqual(s.trials);
  const next=await propose(a,{plan:p,expected:file.expected});
  expect(next.book.definitions).toEqual(a.book.definitions);
  expect(next.book.recourse).toEqual(p);
  expect(extract(next,"east").recourse).toBeUndefined();
  await expect(restore(next,JSON.stringify(file))).rejects.toThrow("original");
  for(const f of [{...file,inspect:"s00"},{...file,plan:{...p,horizon:0}},{...file,external_action_authorized:true}]){
    await expect(restore(a,JSON.stringify(f))).rejects.toThrow();
  }
  p.signals[0].seenBy=[east];
  await expect(propose(a,{plan:p,expected:file.expected})).rejects.toThrow("current");
});
it("fails closed on invalid channels and incomplete combinatorics",()=>{
  const signal=source().signals[0];
  for(const field of [{path:"east.queue.demand"},{path:"east.queue.waiting"},{cuts:[2]},{cuts:[1,0]},
    {cuts:[0,0]},{seenBy:[east,east]},{seenBy:["foo"]},{error:-1},{drift:-1},{fee:-.1}]){
    expect(()=>search(a,{signals:[{...signal,...field}]})).toThrow();
  }
  expect(()=>search(a,{signals:[signal,signal]})).toThrow("one channel");
  expect(()=>search(a,{signals:[],spans:{foo:1}})).toThrow("span");
  const wide=source();wide.signals.forEach(c=>c.cuts=[-1.5,-1,0,1]);
  expect(()=>search(a,wide)).toThrow("47");
  expect(()=>search(a,source(),"s0")).toThrow("current plan");
});
