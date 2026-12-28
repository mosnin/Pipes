// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { inspect } from "@/domain/studio/agent";
import { applySettings, extract, sourceOf } from "@/domain/studio/composition";
import { diagram } from "@/domain/studio/exchange";
import { project } from "@/domain/studio/projection";
import { accounts, choose } from "@/domain/studio/boundary/catalog";
import { audit } from "@/domain/studio/boundary/audit";
import { evaluate } from "@/domain/studio/evaluate";
import { BOUNDS, type Book } from "@/domain/studio/format";
import { releaseId } from "@/domain/studio/release";
import { handles } from "@/domain/studio/sharing/model";
import { arrangement, ordinal, storageTree, derive, type Branch } from "@/domain/studio/sharing/partition";
import { curve } from "@/domain/studio/sharing/curve";
import { compareStorage } from "@/domain/studio/sharing/compare";
import { applySharing, applySplit } from "@/domain/studio/sharing/editing";
import { example } from "@/domain/studio/examples";
import { book, stock, component, mount, carry, flow, outside } from "@/domain/studio/examples/helpers";

const grid=()=>assemble(example("grid"));
function plant(){
  const cell=component("cell","Cell","Closed-loop stock",[
    stock("mass","Feed tank",13,"kg",true),stock("reserve","Reserve","mass * .5","kg",true),
    flow("out","Withdrawal","2","kg/s",true),outside("sink","Reactor")],
    carry("mass","out","sink"),[{id:"receive",name:"Inlet",kind:"inflow",binds:"mass"},
      {id:"give",name:"Outlet",kind:"outflow",binds:"mass"}]);
  const district=component("station","Station","Two identical cells",[
    mount("east","East","cell"),mount("west","West","cell")]);
  return book(2,.25,"s",district,cell);
}
describe("Shared inventory across installed boundaries",()=>{
  it("counts one initial stock, rewrites all deliveries and exposes the actual opening to local equations",()=>{
    const source=assemble(plant());
    const state=applySharing(source,{stock:"buffer",create:"Tank",opening:37,members:["east.receive","west.receive"]});
    const {run}=evaluate(state,{},false,"trace");
    expect(run.series.buffer).toHaveLength(9);
    for(const side of ["east","west"]){
      expect(run.series[side+".mass"]).toEqual(run.series.buffer);
      expect(run.series[side+".reserve"][0]).toBe(18.5);
    }
    expect(run.series.buffer.at(-1)).toBe(29);
    const q=choose(state,"","east.mass");
    expect(q.stocks.map(s=>s.path).sort()).toEqual(["buffer","east.reserve","west.reserve"]);
    expect(audit(run,q,"").totals).toMatchObject({opening:74,closing:66,consistent:true});
    expect(evaluate(assemble(extract(state,"west"))).run.series.mass[0]).toBe(13);
    expect(source.sharing).toBeUndefined();
    expect(source.book.definitions[0].parts).toHaveLength(2);
  });
  it("preserves a transitive hierarchy in projections, inspection and portable definitions",()=>{
    const a=grid();
    expect(a.sharing?.members.size).toBe(6);
    expect(a.sharing?.byOwner.size).toBe(1);
    expect(handles(a,a.root)[0]).toMatchObject({fallback:"80",path:"north.energy",inlet:"north.charge"});
    expect(inspect(a,{view:"sharing",path:"north"})).toMatchObject({items:[{stock:"energy",owner:"energy",joined:2},{via:"north.energy"},{via:"north.energy"}]});
    expect(project(a,a.scopes.get("north")!,1).traces.map(t=>t.from+"→"+t.to)).toContain("north.energy→north.clinic");
    expect(project(a,a.scopes.get("north.clinic")!).traces.map(t=>t.from+"→"+t.to)).toContain("north.clinic.generation→north.clinic.energy");
    expect(diagram(a)).toContain("shared at energy");
    expect(accounts(a)[0].stocks).toHaveLength(1);
    const d=assemble(extract(a,"north"));
    expect(d.sharing?.members.size).toBe(2);
    expect(evaluate(d).run.series["shop.energy"][0]).toBe(80);
    expect(assemble(JSON.parse(sourceOf(a.book))).sharing?.byOwner.get("energy")).toHaveLength(6);
  });
  it("is private by default and preserves nonnegative bounds and units",()=>{
    const create={stock:"buffer",create:"Buffer",opening:10,members:["east.receive"]};
    const each=(modify:(d:Book["definitions"][number])=>void)=>{
      const p=plant();modify(p.definitions[1]);
      return ()=>applySharing(assemble(p),create);
    };
    expect(each(d=>{d.ports.pop();})).toThrow(/inlet and outlet/);
    expect(each(d=>{d.ports[1].binds="reserve";})).toThrow(/inlet and outlet/);
    const a=assemble(plant());
    for(const delta of [{members:["east.mass"]},{opening:-1},{members:["east.receive","east.receive"]},{members:[]},
      {members:["east.give"]},{create:undefined},{stock:"east"},{path:"nope"},{shell:"x"}])
      expect(()=>applySharing(a,{...create,...delta})).toThrow();
    for(const [unit,positive] of [["s",true],["kg",false],["",true]] as const){
      const b=plant();
      b.definitions[0].parts.push({...stock("buffer","Tank",0,unit||"kg",positive),...(!unit?{unit:undefined}:{})});
      expect(()=>applySharing(assemble(b),{...create,create:undefined})).toThrow(/Match the declared units/);
    }
    expect(each(d=>{if(d.parts[0].kind==="stock")d.parts[0].unit="dimensionless";})).toThrow(/named quantity/);
    const b=applySharing(a,create);
    expect(()=>applySharing(b,{...create,stock:"extra"})).toThrow(/already has an owner/);
  });
  it("isolates a single installation and requires explicit fallback edits",()=>{
    const a=grid(),edit={stock:"energy",path:"north",members:["shop.charge"]};
    expect(()=>applySharing(a,{...edit,opening:5})).toThrow(/fallback/);
    const b=applySharing(a,{...edit,opening:5,fallback:true});
    expect(b.sharing?.members.size).toBe(5);
    expect(b.sharing?.members.has("north.clinic.energy")).toBe(false);
    expect(b.sharing?.members.get("north.energy")?.fallback).toBe("5");
    expect(b.sharing?.members.get("south.energy")?.fallback).toBe("80");
    expect(b.scopes.get("north")?.definition.id).not.toBe(b.scopes.get("south")?.definition.id);
    expect(evaluate(b).run.series["north.energy"][0]).toBe(160);
    const c=applySharing(b,{stock:"energy",members:[],opening:0});
    expect(evaluate(c).run.series["north.energy"][0]).toBe(5);
    expect(a.sharing?.members.size).toBe(6);
  });
  it("reconciles opening totals including stocks outside the ownership tree",async()=>{
    const a=applySharing(assemble(plant()),{stock:"buffer",create:"Buffer",opening:26,members:["east.receive","west.receive"]});
    const data=await compareStorage(a,{stock:"buffer"});
    expect(data.original).toMatchObject({opening:26,systemOpening:52});
    expect(data.entries[1]).toMatchObject({status:"different opening",result:{opening:26,systemOpening:39}});
    expect(data.entries[1].delta).toBeUndefined();
  });
});

describe("Independent storage choices",()=>{
  it("reconstructs all five arrangements and compares both three-bank designs at two resolutions",async()=>{
    const a=grid();
    const x=await compareStorage(a,{stock:"energy",locations:true});
    const y=await compareStorage(a,{stock:"energy",finer:true});
    expect(x.metric).toMatchObject({unit:"kwh",path:"loss"});
    expect(x.total).toBe("5");
    expect(x.entries.map(d=>d.banks)).toEqual([1,2,3,3,4]);
    expect(new Set(x.entries.map(e=>e.id)).size).toBe(5);
    for(const [i,n] of [0,58.9871,116.8229,60.5495,118.3854].entries()){
      const trial=x.entries[i];
      expect(trial.status).toBe("measured");
      expect(trial.result?.opening).toBe(160);
      expect(trial.result?.locations).toHaveLength(trial.banks);
      expect(trial.result?.value).toBeCloseTo(n,3);
      expect(Math.abs(y.entries[i].result!.value!-n)).toBeLessThan(.02);
      const {candidate}=derive(a,"energy",i);
      expect(await releaseId(candidate.book)).toBe(trial.id);
      expect(candidate.book.definitions.length).toBeLessThanOrEqual(4);
    }
    expect(x.id).not.toBe(y.id);
  },30000);
  it("uses stable pages and rejects changed sources, candidates and invalid ordinals",async()=>{
    const a=grid();
    const x=await compareStorage(a,{stock:"energy",limit:1});
    const patch={stock:"energy",index:"0",source:x.source,expected:x.entries[0].id};
    expect(await applySplit(a,patch)).toBe(a);
    const b=assemble(applySettings(a,{"north.shop.sun":24}));
    await expect(applySplit(b,patch)).rejects.toThrow(/source changed/);
    await expect(applySplit(a,{...patch,index:2})).rejects.toThrow(/design changed/);
    await expect(compareStorage(b,{stock:"energy",expected:x.id})).rejects.toThrow(/changed/);
    const later=await compareStorage(a,{stock:"energy",limit:1,from:x.next,expected:x.id});
    expect(later.id).toBe(x.id);
    expect(later.next).toBe("2");
    for(const from of [-1,1.5,5,Number.MAX_SAFE_INTEGER+1,"1e2","-2","01","1".repeat(512)])
      await expect(compareStorage(a,{stock:"energy",from})).rejects.toThrow();
    await expect(compareStorage({...a,work:BOUNDS.samples+1},{stock:"energy"})).rejects.toThrow(/horizon/);
  },20000);
  it("refuses a split that would silently park a live supply",async()=>{
    const model=example("grid");
    const d=model.definitions.find(d=>d.id===model.root)!;
    d.parts.push(flow("local","Local","1","kwh/hour"),outside("source","Local plant"));
    d.links.push(...carry("source","local","energy"));
    const x=await compareStorage(assemble(model),{stock:"energy",limit:2});
    expect(x.entries[1]).toMatchObject({status:"refused",reason:expect.stringContaining("local → energy")});
  });
  it("retains brief spikes in time order without including histories in default agent results",async()=>{
    const v=new Float64Array(10001);
    v[751]=101;v[752]=-2;v[9999]=110;v[10000]=12;
    const data=curve("load",v);
    expect(data.low).toBe(-2);expect(data.high).toBe(110);
    expect(data.points.length).toBeLessThanOrEqual(162);
    expect(data.points.filter(p=>p[1]!==0)).toEqual([[751,101],[752,-2],[9999,110],[10000,12]]);
    const a=grid(),q={stock:"energy",limit:1,from:"3"};
    const page=await compareStorage(a,q);
    expect(page.entries[0].result?.detail).toBeUndefined();
    const ui=await compareStorage(a,q,undefined,true);
    expect(ui.id).toBe(page.id);
    expect(ui.entries[0].result?.detail?.curves.length).toBe(3);
    expect(ui.entries[0].result?.detail?.missed.length).toBe(4);
  });
  it("selects exact ranks past the Number boundary without expanding a power set",()=>{
    const children=Array.from({length:100},(_,i)=>({path:"t"+i,count:BigInt(2),children:[{path:"c"+i,count:BigInt(1),children:[]}]}));
    const root:Branch={path:"root",children,count:BigInt(1)+(BigInt(1)<<BigInt(100))};
    const last=ordinal("1267650600228229401496703205376");
    expect(arrangement(root,last).active).toEqual(children.map(c=>c.children[0].path));
    expect(arrangement(root,last-BigInt(1)).active[0]).toBe("t0");
    expect(()=>arrangement(root,last+BigInt(1))).toThrow();
  });
});
