// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {craneSweep} from "@/domain/studio/examples/crane-sweep";
import {regionsSweep} from "@/domain/studio/examples/regions";
import {study,studySeries} from "@/domain/studio/study";
import {architecturePlan,architecturePlans} from "@/domain/studio/architecture/plan";
import {batch,digest,economy,fixed,intervals,price,screeningOnly,targets} from "@/domain/studio/sweep/plan";
import {combine,openScreening,screen,finalRequest,type Piece} from "@/domain/studio/sweep/reduce";

const a=assemble(example("crane"));
const req={...craneSweep,designs:8,partSize:4,finalists:5};
const run=async()=>{
  const p=await price(a,req);
  const pieces=await Promise.all([0,1].map(i=>screen(a,screeningOnly(p),i)));
  return {p,pieces};
};
const renew=async({part,plan,rows}:Piece)=>({part,plan,rows,id:"sp_"+await digest({plan,part,rows})});

it("reuses only the checked library and ranks within an isolated worker",async()=>{
  const source=structuredClone(a.book),p=await price(a,req);
  await expect(openScreening(source,p)).rejects.toThrow(/reserved loads/);
  const copy=screeningOnly(structuredClone(p));
  const wrong=structuredClone(copy);
  wrong.quote.engine="old";
  await expect(openScreening(source,wrong)).rejects.toThrow(/source changed/);
  await expect(openScreening(example("regions"),copy)).rejects.toThrow(/source changed/);
  const opening=openScreening(source,copy);
  source.time.dt=1234;
  copy.quote.id="edited";
  copy.request.study.design[0].payload=400;
  const next=await opening;
  for(const part of [-1,.5,2,NaN])await expect(next(part)).rejects.toThrow(/group/);
  const [second,first]=await Promise.all([next(1),next(0)]);
  const safe=screeningOnly(p);
  const fresh=await screen(a,safe,0);
  expect(first).toEqual(fresh);
  expect(second).toEqual(await screen(a,safe,1));
  first.rows[0].order[0]=100000;
  first.rows.length=0;
  expect(await next(0)).toEqual(fresh);
  expect(await combine(a,p,[second,await next(0)])).toEqual(await combine(a,p,[fresh,second]));
},30000);

it("rechecks reserved settings and bounds after a valid quote",async()=>{
  const p=await price(a,req),s=fixed(p.request.study,batch(p,0),true);
  const book=structuredClone(a.book),quote=architecturePlans(book),session=studySeries(book);
  const expected=architecturePlan(a,s);
  expect(quote(s)).toEqual(expected);
  expect(session.start(s).next().value).toMatchObject({index:0,total:expected.runs});
  delete book.family;
  const conflicting={...s,validation:[{"plant.drive.mass":2}]};
  expect(()=>quote(conflicting)).toThrow(/operating conditions outside/);
  expect(()=>session.study(conflicting)).toThrow(/operating conditions outside/);
  expect(()=>quote({...s,paired:false})).toThrow(/paired replay/);
  expect(()=>quote({...s,validation:s.design})).toThrow(/distinct/);
  const changed=fixed(p.request.study,batch(p,1));
  expect(quote(changed)).toEqual(architecturePlan(a,changed));
  expect(session.study(changed)).toEqual(study(a,changed));
},30000);

it("pins assignments to exact decimal ranks and quotes less expensive grouping",async()=>{
  const p=await price(a,craneSweep);
  expect(p.quote).toMatchObject({complete:true,designs:153,parts:13,runs:764});
  const e=economy(a,p);
  expect(e).toEqual({partSize:31,groups:5,saved:32,runs:732});
  const alt=await price(a,{...craneSweep,partSize:e.partSize});
  expect(alt.quote.runs).toBe(e.runs);
  expect(intervals(alt)).toEqual(intervals(p));
  expect(batch(alt,4)).toEqual(Array.from({length:28},(_,i)=>String(125+i)));
  expect(()=>batch(p,-1)).toThrow();
  expect(()=>batch(alt,5)).toThrow();
  const b=assemble(example("regions"));
  const q=await price(b,regionsSweep);
  expect(q.quote.total).toBe("18446744073709551616");
  const ids=intervals(q);
  expect(ids).toHaveLength(4096);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain("14129926622496892199");
  expect(ids).toEqual(targets(4n**32n,4097,q.request.study.synthesis!.seed));
  expect(()=>targets(7n,8,0)).toThrow();
  await expect(price(b,{...regionsSweep,partSize:4})).rejects.toThrow(/192 groups/);
});

it("binds the quote to workspace and reserved conditions without exposing them in screening",async()=>{
  const {p,pieces}=await run();
  const other=await price(a,req,"other");
  expect(other.quote.id).not.toBe(p.quote.id);
  const q=await price(a,{...req,study:{...req.study,validation:req.study.validation!.slice().reverse()}});
  expect(q.quote.id).not.toBe(p.quote.id);
  expect(screeningOnly(q).request).toEqual(screeningOnly(p).request);
  const next=await screen(a,screeningOnly(q),1);
  expect(next.rows).toEqual(pieces[1].rows);
  await expect(combine(a,p,[pieces[0],next])).rejects.toThrow(/Mixed/);
  await expect(combine(a,other,pieces)).rejects.toThrow(/Mixed/);
  const full=await combine(a,p,pieces);
  expect(await combine(a,p,pieces.slice().reverse())).toEqual(full);
  const s=await finalRequest(a,p,full);
  expect(s.validation).toEqual(full.best.passed?p.request.study.validation:[]);
  expect(study(a,s).candidates.map(c=>c.architecture!.rank)).toEqual(full.shortlist);
  const changed=structuredClone(full);
  changed.rows[0].trace="invalid";
  await expect(finalRequest(a,p,changed)).rejects.toThrow(/measurements changed/);
},15000);

it("rejects missing, mixed, reassigned and internally inconsistent group evidence",async()=>{
  const {p,pieces:[x,y]}=await run();
  await expect(combine(a,p,[x])).rejects.toThrow(/finish/);
  await expect(combine(a,p,[y,y])).rejects.toThrow(/duplicated/);
  const z=structuredClone(y);
  z.rows[0].trace=x.rows[1].trace;
  await expect(combine(a,p,[x,z])).rejects.toThrow(/changed/);
  await expect(combine(a,p,[x,await renew(z)])).rejects.toThrow(/installed design differs/);
  const swap=structuredClone(y);
  swap.rows[1]=x.rows[1];
  await expect(combine(a,p,[x,await renew(swap)])).rejects.toThrow(/Unexpected design/);
  const missing=structuredClone(y);
  missing.rows.pop();
  await expect(combine(a,p,[x,await renew(missing)])).rejects.toThrow(/incomplete/);
  const impossible=structuredClone(y);
  impossible.rows[1].changes++;
  await expect(combine(a,p,[x,await renew(impossible)])).rejects.toThrow(/assignment/);
},15000);

it("blocks rank substitution, duplicate, lossy and out-of-range input on a fixed replay",async()=>{
  const p=await price(a,craneSweep);
  for(const ranks of [["0"],["2","1"],["4","4"],["01"],["153"],["1e2"],["-1"],["1.2"]]){
    expect(()=>study(a,fixed(p.request.study,ranks))).toThrow();
  }
  await expect(price(a,{...req,study:fixed(p.request.study,["1"])})).rejects.toThrow(/own ranks/);
});
