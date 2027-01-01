// @vitest-environment node
import {afterEach,expect,it,vi} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {sameContent} from "@/domain/studio/composition";
import {studioService} from "@/domain/studio/service";
import {combinedOrder} from "@/domain/studio/merge/order";
import {scan,confirmReview} from "@/domain/studio/merge/review";
import {compareLanguage,requested,type Four} from "@/domain/studio/merge/language";
import {reconcile} from "@/domain/studio/merge/reconcile";
import {reviewDrafts} from "@/domain/studio/merge/sample";
import {relation} from "@/domain/studio/merge/samples";
import {convexWorld} from "../support/convex-world";

const clone=<T>(x:T)=>structuredClone(x);
function sample(conflicting=false){
  const base=assemble(example("research"));
  const {left,right}=reviewDrafts(base,conflicting);
  return [base,left,right] as const;
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

it("weaves independent keyed insertions and exposes incompatible relative orders",()=>{
  const ids=(s:string)=>[...s];
  expect(combinedOrder([ids("ab"),ids("ayb"),ids("axb")])).toEqual(ids("axyb"));
  expect(combinedOrder([ids("abc"),ids("bac"),ids("acb")])).toBeUndefined();
  expect(combinedOrder([ids("ab"),ids("axb"),ids("abx")])).toBeUndefined();
  expect(combinedOrder([ids("abcd"),ids("bacd"),ids("abdc")])).toEqual(ids("badc"));
});

it("keeps the one-sided and identical version laws with removals, reorders and additions",()=>{
  const [b,l,r]=sample();
  const replacement=clone(l.book);
  replacement.definitions.reverse();
  replacement.definitions[0].parts.reverse();
  replacement.definitions[0].measures=[];
  const extra=assemble(replacement);
  for(const v of [l,r,extra,b]){
    for(const q of [reconcile(b,v,v),reconcile(b,b,v),reconcile(b,v,b)])
      expect(sameContent(q.candidate?.book,v.book)).toBe(true);
  }
  const a=reconcile(b,l,r),c=reconcile(b,r,l);
  expect(sameContent(a.candidate?.book,c.candidate?.book)).toBe(true);
  expect(sameContent(b.book,assemble(example("research")).book)).toBe(true);
});

it("identifies competing edits by stable path and applies only explicit, current choices",async()=>{
  const [b,l,r]=sample(true);
  const initial=await scan([b,l,r]);
  expect(initial).toMatchObject({conflicts:1,pending:1});
  expect(initial.candidate).toBeUndefined();
  const item=initial.rows.find(x=>x.unresolved)!;
  expect(item.path).toEqual(["pools","review_slots","limit"]);
  const check=async(side:"base"|"left"|"right")=>scan([b,l,r],{[item.id]:side});
  const left=await check("left"),right=await check("right");
  expect(left.outcome?.pools[0].jointOverrun).toBe(true);
  expect(right.outcome?.pools[0].entries[3]?.margin).toBe(0);
  expect(right.stamp).toBe(initial.stamp);
  expect(left.outcome?.expected).not.toBe(right.outcome?.expected);
  expect(()=>confirmReview(right,left.outcome!.expected,true)).toThrow(/changed/);
  expect(()=>confirmReview(initial,"",true)).toThrow(/Resolve/);
  expect(()=>reconcile(b,l,r,{c77777:"base"})).toThrow(/choices/);
});

it("keeps delete/edit conflicts explicit and catches a dangling dependency from independent edits",()=>{
  const base=clone(example("water"));
  const tank=base.definitions.find(d=>d.id==="tank")!;
  tank.parts.push({id:"spare",name:"Spare",kind:"constant",value:2,unit:"m^2"});
  const left=clone(base),right=clone(base);
  const parts=(q:typeof base)=>q.definitions.find(d=>d.id==="tank")!.parts;
  parts(left).pop();
  parts(right).at(-1)!.name="Revised spare";
  const b=assemble(base),l=assemble(left),r=assemble(right);
  const d=reconcile(b,l,r);
  expect(d.pending).toBe(1);
  const row=d.rows.find(x=>x.unresolved)!;
  expect(row.detail).toBe("delete/edit");
  expect(parts(reconcile(b,l,r,{[row.id]:"right"}).candidate!.book).at(-1)?.name).toBe("Revised spare");
  expect(parts(reconcile(b,l,r,{[row.id]:"left"}).candidate!.book)).toEqual(parts(left));
  parts(right).at(-1)!.name="Spare";
  const value=parts(right).find(p=>p.id==="level");
  if(value?.kind!=="auxiliary")throw Error("Check tank");
  value.equation="volume / (area + spare)";
  const invalid=reconcile(b,l,assemble(right));
  expect(invalid.pending).toBe(0);
  expect(invalid.candidate).toBeUndefined();
  expect(invalid.error).toMatch(/spare/);
  const deleted=invalid.rows.find(x=>x.detail==="delete")!;
  expect(reconcile(b,l,assemble(right),{[deleted.id]:"base"}).candidate).toBeTruthy();
});

it("finds a joint resource overrun, effective defaults, new event words and sampled disagreement",async()=>{
  const [b,l,r]=sample();
  const review=await scan([b,l,r]);
  const {controls,pools,language,replay,expected}=review.outcome!;
  expect(review).toMatchObject({conflicts:0,pending:0,editCount:6});
  expect(pools[0].entries.map(q=>q?.peak)).toEqual([15,16,16,17]);
  expect(pools[0].jointOverrun).toBe(true);
  expect(controls.map(x=>[x.path,x.entries.map(v=>v?.value)])).toEqual([
    ["data.capacity",[8,8,9,9]],["methods.capacity",[7,8,7,8]]
  ]);
  expect(controls[0].entries.every(e=>e?.override==="data")).toBe(true);
  expect(language).toMatchObject({closed:true,states:41,transitions:410,status:"different"});
  expect(language?.witnesses[0]).toEqual({check:"admission",expected:false,actual:[false,false,false,true],
    events:["assign","data.accept","data.reopen"]});
  expect(replay.grids.map(g=>[g.dt,g.samples,g.changed,g.differences])).toEqual([
    [.1,22403,2,26],[.05,44763,2,52]
  ]);
  expect(replay.grids[1].measures.some(m=>m.relation==="disagreement")).toBe(true);
  expect(()=>confirmReview(review,expected)).toThrow(/outstanding/);
  expect(confirmReview(review,expected,true).candidate.book).toEqual(review.candidate?.book);
});

it("covers event alternatives denied even in the base and withholds a conclusion at each cutoff",()=>{
  const [b,l,r]=sample();
  expect(compareLanguage([b,l,b,l])).toMatchObject({closed:true,status:"preserved",witnesses:[]});
  for(const limit of ["states","transitions","work"])
    expect(compareLanguage([b,l,b,l],{[limit]:1})).toMatchObject({closed:false,status:"unknown",limit});
  const mixed=reconcile(b,l,r).candidate!;
  const witness=compareLanguage([b,l,r,mixed],{transitions:70})!;
  expect(witness.closed).toBe(false);
  if(witness.witnesses.length)expect(witness.status).toBe("different");
  for(let k=0;k<16;k++){
    const q=[0,1,2,3].map(x=>Boolean(k&(1<<x))) as Four<boolean>;
    expect(requested(q)===q[3]).toBe(["preserved","same"].includes(relation(q)));
  }
});

it("refuses to compare incompatible clocks and replays the original targets",async()=>{
  const b=assemble(example("water"));
  const l=clone(b.book),r=clone(b.book);
  l.time.dt/=2;
  const changed=await scan([b,assemble(l),b]);
  expect(changed.outcome?.replay).toMatchObject({status:"unknown",grids:[]});
  r.definitions[0].measures=[];
  const check=await scan([b,b,assemble(r)],{},"reserve");
  const goal=check.outcome?.replay.grids[0].measures.find(m=>m.name==="Reserve");
  expect(goal?.min).toBe(450);
  expect(goal?.values[3]).toBe(goal?.values[0]);
  expect((await scan([b,b,b],{},"missing")).outcome?.replay.status).toBe("unknown");
});

it("holds a write until the stored versions, acknowledgements, grant and ancestry agree",async()=>{
  const {repos,owner,other}=await convexWorld();
  const api=studioService(repos);
  const [b,l,r]=sample();
  const {id:base}=await api.save(owner,b.book);
  const {id:left}=await api.save(owner,l.book,base);
  const {id:right}=await api.save(owner,r.book,base);
  const q=await scan([b,l,r]);
  const approved={base,left,right,stamp:q.stamp,expected:q.outcome!.expected,acknowledge:true};
  await expect(api.merge(other,approved)).rejects.toThrow(/unavailable/);
  await expect(api.merge({...owner,role:"Viewer"},approved)).rejects.toThrow();
  await expect(api.merge(owner,{...approved,base:left})).rejects.toThrow(/common base/);
  await expect(api.merge(owner,{...approved,stamp:"fm_"+"1".repeat(64)})).rejects.toThrow(/changed/);
  await expect(api.merge(owner,{...approved,picks:{c1:"base"}})).rejects.toThrow(/changed/);
  await expect(api.merge(owner,{...approved,acknowledge:false})).rejects.toThrow(/outstanding/);
  expect(await api.list(owner)).toHaveLength(3);
  const next=await api.merge(owner,approved);
  expect(next).toMatchObject({historyMatched:true,id:q.outcome!.target,parent:base,merge:{left,right,expected:approved.expected}});
  expect((await api.version(owner,next.id)).book).toEqual(q.candidate?.book);
  expect(await api.merge(owner,approved)).toMatchObject({replayed:true,historyMatched:true});
  expect(await api.list(owner)).toHaveLength(4);
  const reuse=await scan([b,l,b]);
  expect(await api.merge(owner,{...approved,right:base,stamp:reuse.stamp,expected:reuse.outcome!.expected}))
    .toMatchObject({id:left,replayed:true,historyMatched:false});
  expect((await api.version(owner,left)).merge).toBeUndefined();
},30000);

it("recomputes portable evidence and rejects tampered sources, choices, results and excess bytes",async()=>{
  const {execute,MAX_REVIEW_BYTES}=await import("@/components/studio/merge/worker");
  const {file}=await execute({example:example("research"),conflict:false});
  expect((await execute({text:JSON.stringify(file)})).file).toEqual(file);
  for(const patch of [{seal:"1".repeat(64)},{stamp:"fm_"+"0".repeat(64)},
    {expected:"fr_"+"3".repeat(64)},{picks:{c1:"base"}},{books:[file.books[0],file.books[2],file.books[1]]}]){
    await expect(execute({text:JSON.stringify({...file,...patch})})).rejects.toThrow(/changed/);
  }
  await expect(execute({text:"é".repeat(MAX_REVIEW_BYTES/2+1)})).rejects.toThrow(/768/);
  const privateInput=clone(file);
  privateInput.books[1].definitions[0].note="password: "+("test".repeat(3));
  await expect(execute({text:JSON.stringify(privateInput)})).rejects.toThrow(/credentials/);
},15000);

it("reports changed target definitions even when replay meets the original numerical bounds",async()=>{
  const [base]=sample();
  const updated=clone(base.book);
  for(const d of updated.definitions)d.measures=[];
  const draft=assemble(updated);
  const {outcome}=await scan([base,draft,base]);
  expect(outcome?.flags).toContain("Original measurement definitions changed");
  const original=outcome!.replay.grids[0].measures;
  expect(original.length).toBeGreaterThan(0);
  expect(original.every(m=>sameContent(m.retained,[true,false,true,false]))).toBe(true);
  expect(original.every(m=>m.values[0]===m.values[3])).toBe(true);
});

it("binds long event witnesses to an ordered lossless dictionary",async()=>{
  const {languageEvidence}=await import("@/domain/studio/merge/language");
  const [base,left,right]=sample();
  const report=compareLanguage([base,left,right,reconcile(base,left,right).candidate!])!;
  const encoded=languageEvidence(report)!;
  expect(encoded.names.length).toBeLessThan(report.witnesses.flatMap(w=>w.events).length);
  expect(new Set(encoded.names).size).toBe(encoded.names.length);
  expect(encoded.witnesses.map(w=>({...w,events:w.events.map(i=>encoded.names[i])}))).toEqual(report.witnesses);
  expect(languageEvidence()).toBeUndefined();
});
