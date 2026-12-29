// @vitest-environment node
import {check} from "@/components/studio/propagation/worker";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {applySettings,sameContent} from "@/domain/studio/composition";
import {rework} from "@/domain/studio/examples/rework";
import {rotatingDispatch} from "@/domain/studio/examples/handoff";
import {decimal,zero,one} from "@/domain/studio/invariance/fraction";
import {checkInverse,compare,negate,product,resolve} from "@/domain/studio/propagation/matrix";
import {envelopes,witness} from "@/domain/studio/propagation/limits";
import {transient} from "@/domain/studio/propagation/clock";
import {study} from "@/domain/studio/propagation/study";
import {review,proposal,format,reopen,certify,type Proof} from "@/domain/studio/propagation/record";
import {inspectPropagation} from "@/domain/studio/propagation/agent";

const original=()=>assemble(rework());
const convert=(m:number[][])=>m.map(row=>row.map(decimal));
const fixed=(gain:number)=>assemble(applySettings(assemble(rotatingDispatch()),{phase:.5,"east.gain":gain}));
const load=(limit:number)=>({loads:[{state:"east.backlog.offset",rate:1,limit}],options:[]});
function result(p:Proof){
  if(p.mode!=="response")throw Error("Expected a comparison response");
  return p;
}
it("accounts for accumulation on every return through two shared branches and five copies",async()=>{
  const r=result(await certify(original()));
  expect(r.coordinates.map(x=>x.definition)).toEqual(Array(5).fill("stage"));
  expect(r.status).toBe("breach");
  expect(r.decay).toBe("5/66");
  expect(r.env).toMatchObject({bound:["48/5","36/5","24/5","18/5","59/10"],breached:[0,1,4],open:[],checked:5,
    upper:{multiple:"5/6",tied:[0,1]},lower:{multiple:"5/6",tied:[0,1]}});
  expect(r.env.states[0]).toMatchObject({returned:"15/22",multiplier:"22/7",margin:"-8/5",crosses:{k:3,at:"198/5"}});
  expect(r.clock).toMatchObject({attainable:true,hit:{index:0,method:"step",by:"4429336271/268435456"},
    safeUntil:"2214668135/134217728",active:[0,1,2,3,4]});
  expect(r.clock?.samples).toHaveLength(33);
  expect(r.clock?.samples[0].values).toEqual(Array(5).fill(["0","0"]));
});
it("treats a mixed sign gap as unresolved and separately proves a breach by constant forcing",async()=>{
  const a=fixed(1);
  const s=result((await review(a,load(1))).proof);
  expect(s.signs).toBeUndefined();
  expect(s.status).toBe("open");
  expect(s.env.states[0]).toMatchObject({high:"4/3",floor:"4/5",status:"open"});
  expect(s.env.upper.multiple).toBe("3/4");
  expect(s.env.lower.multiple).toBe("5/4");
  expect(s.clock?.attainable).toBe(false);
  expect(s.clock?.comparisonBy).toBeDefined();
  expect(s.clock?.hit).toBeUndefined();
  const t=result((await review(a,load(.7))).proof);
  expect(t.status).toBe("breach");
  expect(t.clock?.hit).toMatchObject({index:0,method:"steady"});
  expect(result((await review(a,load(2))).proof).clock?.allTime).toBe(true);
});
it("isolates a nondecaying direction from a failure of comparison",async()=>{
  const a=fixed(4),b=assemble(applySettings(original(),{share:2}));
  const p=(await review(a,load(1))).proof;
  expect(p).toMatchObject({status:"unproved",obstruction:{state:["2","1","0","0"],rate:["0","3","0","0"]}});
  const s=await certify(b);
  expect(s).toMatchObject({status:"nondecaying",signs:[1,1,1,1,1]});
  const x=resolve(convert([[-1,-2],[-.5,-1]]));
  expect(x.signs).toEqual([1,-1]);
  if(x.kind!=="obstruction")throw Error("Expected a neutral direction");
  expect(x.rate.every(v=>!v.n)).toBe(true);
  expect(x.state.map(String)).toEqual(["2","1"]);
});
it("exposes an attainable signed witness and checks both inverse identities",()=>{
  for(const k of [1,-1]){
    const a=convert([[-2,-.5,0],[-.5*k,-1,0],[0,0,-3]]);
    const r=resolve(a);
    if(r.kind!=="inverse")throw Error("Missing inverse");
    expect(!!r.signs).toBe(k===1);
    const w=witness(r,[one,one,one],0);
    expect(w.forcing.map(String)).toEqual(["1","-1","0"]);
    expect(product(negate(a),w.steady).map(String)).toEqual(["1","-1","0"]);
    expect(w.steady[0].toString()).toBe(k===1?"6/7":"2/3");
    checkInverse(negate(compare(a)),r.g,true);
    r.g[0][1]=zero;
    expect(()=>checkInverse(negate(compare(a)),r.g,true)).toThrow("verify");
  }
});
it("keeps inactive states and exact zero limits separate from missing limits",async()=>{
  const a=original();
  const state="east.review.work";
  const none=result((await review(a,{loads:[{state,rate:1}],options:[]})).proof);
  expect(none.status).toBe("unrated");
  expect(none.clock).toBeUndefined();
  const flat=result((await review(a,{loads:[{state,rate:0,limit:0}],options:[]})).proof);
  expect(flat.status).toBe("within");
  expect(flat.clock).toBeUndefined();
  expect(flat.env.upper.multiple).toBeUndefined();
  const tiny=result((await review(a,{loads:[{state,rate:1,limit:0}],options:[]})).proof);
  expect(tiny.clock?.safeUntil).toBe("0");
  expect(tiny.clock?.hit?.index).toBe(1);
  expect(tiny.env.upper.multiple).toBe("0");
});
it("uses weighted decay when the transient grid ends before a slow crossing",()=>{
  const a=convert([[-.001,0],[0,-2]]);
  const r=resolve(a);
  if(r.kind!=="inverse")throw Error("Missing inverse");
  const env=envelopes(a,r,[one,zero],[decimal(999),zero]);
  const t=transient(a,r,env,decimal(90))!;
  expect(t.safeUntil?.toString()).toBe("64");
  expect(t.samples.at(-1)?.at.toString()).toBe("64");
  expect(t.hit?.method).toBe("steady");
  expect(t.hit?.by.approx()).toBeGreaterThan(6907);
  expect(t.active).toEqual([0]);
});
it("intersects all limits along each change and rechecks the decimal revisions against their assembled equations",async()=>{
  const a=original(),copy=structuredClone(a.book);
  const before=result(await certify(a)),expected=before.expected;
  expect(before.options.map(x=>x.required)).toEqual(["8/9","17/25","26/135","8/27",undefined]);
  expect(before.options[0]).toMatchObject({step:"1/9",binding:[0,1],value:8/9});
  for(const [option,change] of before.options.entries()){
    const choice={expected,option};
    if(option===4){
      expect(change.reason).toMatch(/endpoint/);
      await expect(review(a,undefined,choice)).rejects.toThrow("verified forecast");
      continue;
    }
    const after=await review(a,undefined,choice);
    const s=result(after.proof);
    expect(s.status).toBe("within");
    expect(s.env.bound).toEqual(change.forecast);
    expect(after.model.controls.get(change.path)).toBe(change.value);
    expect(s.clock?.hit).toBeUndefined();
    const edit={base:before.source,checked:s.expected,choice};
    expect((await proposal(a,edit)).book).toEqual(after.model.book);
    await expect(proposal(after.model,edit)).rejects.toThrow("original system changed");
    await expect(proposal(a,{...edit,checked:expected})).rejects.toThrow("evidence changed");
    await expect(review(after.model,undefined,choice)).rejects.toThrow("study changed");
  }
  expect(sameContent(a.book,copy)).toBe(true);
});
it("does not optimize the external load, change signs, increase links or pretend that a missing setting exists",async()=>{
  const a=original();
  const plan={...a.book.propagation!,options:[{path:"share",to:-1},{path:"east.receive",to:1},
    {path:"relay.bias",to:0},{path:"unknown",to:0},{path:"west.repeat",to:.4}]};
  const s=result((await review(a,plan)).proof);
  expect(s.options.every(v=>v.reason&&!v.forecast)).toBe(true);
  expect(s.options[2].reason).toMatch(/background/);
  const dup=plan.loads[0];
  expect(()=>study(a,{loads:[dup,dup],options:[]})).toThrow("repeated");
  expect(()=>study(a,{loads:[dup],options:[plan.options[1],plan.options[1]]})).toThrow("once");
  expect(()=>study(a,load(1))).toThrow("Unknown");
  expect(()=>study(a,{loads:[{...dup,rate:-1}],options:[]})).toThrow("nonnegative");
});
it("recomputes reports including the entire trace, planned change and source before admitting a replay",async()=>{
  const a=original(),proof=result(await certify(a));
  const file={format,book:a.book,proof};
  expect((await reopen(JSON.stringify(file))).proof).toEqual(proof);
  for(const set of [
    (x:typeof file)=>x.proof.clock!.samples[5].values[1]=["1","1"],
    (x:typeof file)=>x.proof.options[0].value=.95,
    (x:typeof file)=>x.book.propagation!.loads[0].rate=1,
    (x:typeof file)=>x.proof.comparison[1][0]="3",
    (x:typeof file)=>x.proof.expected=x.proof.source
  ]){
    const changed=structuredClone(file);
    set(changed);
    await expect(reopen(JSON.stringify(changed))).rejects.toThrow("file changed");
  }
  await expect(reopen("x".repeat(3*1024*1024+1))).rejects.toThrow("3 MiB");
});
it("pages agent evidence with occurrence-specific effects, fixed stamps and obstruction diagnostics",async()=>{
  const a=original(),{expected}=await certify(a);
  const open=(query:object)=>inspectPropagation(a,{expected,...query},0,50);
  expect(await open({show:"effects",state:0})).toMatchObject({items:[
    {contribution:"44/7"},{contribution:"0"},{contribution:"12/7"},{contribution:"0"},{contribution:"8/5"}]});
  expect(await open({show:"trace",state:0})).toMatchObject({next:12,total:33});
  expect(await open({show:"proof"})).toMatchObject({total:5});
  await expect(open({show:"states",state:0})).rejects.toThrow("state index");
  await expect(open({show:"counter"})).rejects.toThrow("No failed");
  await expect(open({show:"forecast",option:7})).rejects.toThrow("Unknown");
  const b=fixed(4),plan=load(1),c=await review(b,plan);
  expect(await inspectPropagation(b,{plan,show:"counter",expected:c.proof.expected})).toMatchObject({kind:"unproved",total:4});
  await expect(inspectPropagation(b,{plan,show:"states",expected:c.proof.expected})).rejects.toThrow("contraction");
});

it("treats stored lag stages as separate coordinates and refuses transport histories",async()=>{
  const book=rework();
  delete book.propagation;
  const w=book.definitions[0].links.find(q=>q.from==="relay.total"&&q.to==="east.external")!;
  w.delay={order:3,time:2};
  const z=await check({book});
  expect(z.proof).toBeUndefined();
  const lags=z.states.filter(v=>v.lag?.type==="information");
  expect(lags).toHaveLength(3);
  const plan={loads:[{state:lags[1].path,rate:1,limit:.1}],options:[]};
  const t=await check({book,plan});
  expect(t.proof?.status).toBe("breach");
  expect(t.proof?.coordinates).toEqual(z.states);
  w.delay={order:"pipeline",time:2};
  await expect(check({book})).rejects.toThrow(/transport|Pipeline|pipeline/);
});
it("provides an editable recovery path after stale state paths and checks imported forecasts",async()=>{
  const a=original();
  const b=structuredClone(a.book);
  b.propagation!.loads[0].state="old.work";
  const stale=await check({book:b});
  expect(stale.proof).toBeUndefined();
  expect(stale.invalid).toContain("old.work");
  expect(stale.states).toHaveLength(5);
  const restored=await check({book:b,plan:a.book.propagation});
  expect(restored.proof).toEqual(await certify(a));
  expect(restored.example).toBe(true);
  const trial=await check({book:restored.book,choice:{expected:restored.proof!.expected,option:0}});
  expect(trial.before).toEqual(restored.proof);
  expect(trial.proof?.status).toBe("within");
  const file={book:trial.book,format,proof:trial.proof};
  expect((await check({text:JSON.stringify(file)})).proof).toEqual(trial.proof);
  file.book.propagation!.options[0].to=.4;
  await expect(check({text:JSON.stringify(file)})).rejects.toThrow("file changed");
});
