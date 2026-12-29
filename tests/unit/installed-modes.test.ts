// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {applySettings,extract,nest} from "@/domain/studio/composition";
import {coolingYard} from "@/domain/studio/examples/cooling-yard";
import {twinYards} from "@/domain/studio/examples/twin-yards";
import {book,component,mount} from "@/domain/studio/examples/helpers";
import {install,modify,record,resolve} from "@/domain/studio/modes/compile";
import {inspect} from "@/domain/studio/modes/agent";
import {match,plan,readings,sample} from "@/domain/studio/modes/study";
import {pack,preview,reopen,save,study} from "@/domain/studio/modes/receipt";
import {analyze,identify,initial,rotating} from "@/domain/studio/wiring/contingency";
import {certify} from "@/domain/studio/wiring/record";
import {releaseId} from "@/domain/studio/release";

const a=assemble(twinYards());
const all=study(a);
const startup=async()=>{
  const source=assemble(coolingYard());
  const q=rotating(source)!;
  const p=await certify(source,q);
  const settings=initial(q);
  settings.signals.forEach(v=>{v.tolerance=5;});
  const x=analyze(source,p,settings);
  const {policy}=await identify(p,x);
  const edit={op:"record",settings,example:"rotation",expected:p.expected,policy} as const;
  return {source,p,x,edit};
};

it("separates passing subsystems from failures at a shared parent",async()=>{
  const s=await all;
  expect(s.summary).toMatchObject({complete:true,pass:30,miss:6,invalid:0,clear:23,conditional:7,
    definitions:1,instances:2,cost:4,readings:4,total:"36"});
  const watts=[58,68,73,58,58,63];
  for(const [id,row] of s.rows.entries()){
    const [l,r]=[Math.floor(id/6),id%6];
    const kw=watts[l]+watts[r];
    expect(row.cases).toEqual([l,r]);
    expect(row.data[0]).toEqual([kw,kw]);
    expect(row.localFailures).toEqual([0,0]);
    expect(row.otherFailures).toBe(kw>135?2:0);
    expect(row.status).toBe(kw>135?"miss":"pass");
    expect(Math.max(...row.data[1])).toBeLessThan(10);
    const match=readings(s,row)[0];
    expect(match.pass).toBe(kw<=135);
    if(row.alternative)expect(s.rows[Number(row.alternative)].confidence).toBe("clear");
  }
  expect(s.rows[14]).toMatchObject({status:"miss",cases:[2,2],alternative:"15",issue:"Shared feeder · demand"});
});

it("holds the decision at a shared boundary and withholds unknown observations",async()=>{
  const s=await all;
  const current=sample(s,s.rows[0]);
  expect(match(s,current)).toMatchObject({status:"matched",layouts:[22,22],possible:["0"]});
  const boundary={...current,"alpha.east.load":19,"beta.east.load":19};
  expect(match(s,boundary)).toEqual({status:"hold",layouts:null,possible:["0","1","6","7"],failures:["7"]});
  expect(match(s,{...current,"alpha.east.load":41})).toMatchObject({status:"outside",layouts:null});
  expect(()=>match(s,{})).toThrow();
  expect(()=>match(s,{...current,arbitrary:17})).toThrow();
  expect(()=>match(s,{...current,"beta.east.load":NaN})).toThrow();
});

it("reuses unchanged copies, splits the ancestor path and leaves the original declaration dormant",()=>{
  const v=twinYards();
  const parent=component("region","Region","Two sites.",[mount("one","One","campus"),mount("two","Two","campus")]);
  const root=assemble(book(3,.05,"hour",parent,...v.definitions));
  const list=resolve(root);
  const t=install(root,list,[1,1,2,1]).system;
  const ref=(name:string)=>t.scopes.get(name)!.definition.id;
  expect(ref("one")).not.toBe(ref("two"));
  expect(ref("one.alpha")).toBe(ref("one.beta"));
  expect(ref("one.alpha")).toBe(ref("two.beta"));
  expect(ref("one.alpha")).not.toBe(ref("two.alpha"));
  expect(resolve(t)).toEqual([]);
  expect(resolve(root)).toHaveLength(4);
  const fixed=install(root,list,[0,1,1,1]).system;
  expect(fixed.book.definitions.length).toBe(root.book.definitions.length);
  const changed=assemble(modify(root,"one.alpha"));
  expect(resolve(changed).map(v=>v.path)).toEqual(["one.beta","two.alpha","two.beta"]);
  expect(root.book.definitions).toHaveLength(6);
  const quote=plan(root,{});
  expect(quote.quote.complete).toBe(false);
  expect(quote.quote.total).toBe("1296");
});

it("preserves the plan across extract and insert and rejects mismatched nominal data",async()=>{
  const lib=extract(a,"alpha");
  const copy=assemble(nest(a,"",lib,"gamma").book);
  expect(resolve(copy)).toHaveLength(3);
  expect(copy.scopes.get("gamma")?.definition.modes).toEqual(copy.scopes.get("alpha")?.definition.modes);
  const changed=assemble(applySettings(a,{"alpha.north.load":36}));
  expect(()=>plan(changed,{})).toThrow(/Nominal/);
  const broken=twinYards();
  const m=broken.definitions[1].modes!;
  m.cases[1].assignment[0]=2;
  expect(()=>resolve(assemble(broken))).toThrow();
  const unobserved=twinYards();
  unobserved.definitions[1].modes!.signals=[];
  expect(()=>resolve(assemble(unobserved))).toThrow(/same reading/);
});

it("keeps incomplete results scoped to a page and rejects mismatched exports",async()=>{
  const s=await study(a,{start:"12",limit:4,readings:[8,0]});
  expect(s.summary).toMatchObject({complete:false,next:"16",tested:4,pass:2,miss:2,clear:0});
  expect(match(s,sample(s,s.rows[3]))).toMatchObject({layouts:null,status:"partial"});
  expect(()=>plan(a,{start:"01"})).toThrow();
  expect(()=>plan(a,{readings:[1,1]})).toThrow();
  expect(()=>plan(a,{start:"36"})).toThrow();
  const file=pack(a,s);
  expect((await reopen(file)).report).toEqual(s);
  const other=JSON.parse(file);
  other.report.rows[2].status="pass";
  await expect(reopen(JSON.stringify(other))).rejects.toThrow(/match/);
  expect(await inspect(a,{show:"quote",request:s.request})).toMatchObject({next:"16",total:"36"});
  expect(await inspect(a,{show:"checks",request:s.request,id:"14",expected:s.expected}))
    .toMatchObject({status:"miss",localFailures:[0,0],otherFailures:2});
  await expect(inspect(a,{show:"signals",request:{limit:1},expected:s.expected})).rejects.toThrow(/changed/);
  await expect(inspect(a,{show:"checks",id:"14"})).rejects.toThrow();
},30000);

it("records a previewed rule without activating links and requires matching study, policy and checked system",async()=>{
  const {source,p,x,edit}=await startup();
  const book=record(source,p,x);
  const checked=await releaseId(book);
  const installed=assemble(book);
  expect(installed.root.definition.modes).toEqual(a.scopes.get("alpha")?.definition.modes);
  expect(installed.wires).toEqual(source.wires);
  expect((await study(installed)).summary).toMatchObject({pass:6,clear:6,cost:2});
  expect(await save(source,{edit,checked})).toEqual(book);
  const remove={op:"remove",path:""} as const;
  const original=await preview(installed,remove);
  expect(original.book).toEqual(source.book);
  await expect(save(source,{edit,checked:p.source})).rejects.toThrow(/changed/);
  await expect(save(source,{edit:{...edit,settings:{...edit.settings,budget:1}},checked})).rejects.toThrow(/changed/);
  const slice=await certify(source,{...p.request,limit:1,start:22});
  expect(()=>record(source,slice,x)).toThrow(/complete/);
},30000);
