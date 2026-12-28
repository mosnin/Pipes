// @vitest-environment node
import { expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { applySettings } from "@/domain/studio/composition";
import { balance } from "@/domain/studio/examples";
import { packingChanges, packingNetwork } from "@/domain/studio/examples/packing";
import { book, carry, component, constant, flow, outside, stock } from "@/domain/studio/examples/helpers";
import { orderPlan, members } from "@/domain/studio/contributions/orders";
import { allocation } from "@/domain/studio/contributions/values";
import { installedDifferences } from "@/domain/studio/contributions/alternative";
import { explainChange } from "@/domain/studio/contributions/agent";
import { matches, packet, prepare, runComparison } from "@/domain/studio/contributions/model";

function packing(hierarchy="nested",reading="end") {
  const a=assemble(packingNetwork());
  const answer=runComparison(a,{...packingChanges,hierarchy,reading});
  if(answer.status !== "complete") throw Error(answer.message);
  return answer;
}

it("allocates the shared carrier exactly and identifies competition between distinct copies of the line",()=>{
  const answer=packing();
  expect(answer.quote).toMatchObject({cases:24,calls:48,orders:"24"});
  expect(answer.result).toMatchObject({baseline:128,changed:176,delta:48,error:0});
  expect(answer.missed).toBe(17);
  expect(answer.stability).toMatchObject({maxDrift:0,maxShareDrift:0,maxPairDrift:0});
  const top=answer.result.rows.filter(row=>!row.parent);
  expect(top.map(row=>[row.path,row.alone])).toEqual([["carrier",0],["east",0],["west",0]]);
  const part=(key:string)=>answer.result.rows.find(row=>row.path===key)!;
  expect(part("east").contribution).toBeCloseTo(40/3,10);
  expect(part("west").contribution).toBeCloseTo(16/3,10);
  expect(part("carrier").contribution).toBeCloseTo(88/3,10);
  expect(part("east.check.limit").contribution).toBeCloseTo(20/3,10);
  expect(part("east.pack.limit").contribution).toBeCloseTo(20/3,10);
  expect(part("west.pack.limit").contribution).toBeCloseTo(8/3,10);
  const main=answer.result.pairs.filter(p=>!p.parent);
  expect(main.map(p=>[p.left,p.right])).toEqual([["carrier","east"],["carrier","west"],["east","west"]]);
  expect(main.map(p=>p.value*3)).toEqual([112,64,-32]);
  for (const p of main) {
    const {start,left,right,both}=p.witness;
    const v=(i:number)=>answer.cases[i].value;
    const joint=v(both)-v(left)-v(right)+v(start);
    expect(Math.abs(joint)).toBe(Math.max(Math.abs(p.max),Math.abs(p.min)));
  }
  expect(part("carrier")).toMatchObject({min:0,max:48,contexts:4});
  expect(answer.history.times).toHaveLength(33);
  const {history:h}=answer;
  h.times.forEach((t,i)=>{
    expect(h.changed[i]-h.baseline[i]).toBeCloseTo(6*t,11);
    const effects=answer.result.rows.flatMap((r,j)=>r.parent?[]:[h.traces[j][i]]);
    expect(effects.reduce((x,y)=>x+y,0)).toBeCloseTo(6*t,11);
  });
});

it("keeps the same target for flat orders and changes the allocation when a shared constraint is active",()=>{
  const r=packing("flat");
  expect(r.quote).toMatchObject({cases:32,calls:64,orders:"120"});
  expect(r.result.delta).toBe(48);
  expect(r.result.rows).toHaveLength(5);
  expect(r.result.rows.find(t=>t.path==="carrier.limit")!.contribution).toBeCloseTo(20.2666666667,7);
  expect(r.result.rows.reduce((total,row)=>total+row.contribution,0)).toBeCloseTo(48,11);
});

it("distinguishes a time integral from the instantaneous trajectory",()=>{
  const r=packing("nested","integral");
  expect(r.result.delta).toBeCloseTo(192,10);
  expect(r.history.changed.at(-1)).toBe(176);
  expect(r.history.unit).toBe("item");
  expect(r.unit).not.toBe(r.history.unit);
  expect(packing("nested","minimum").result.delta).toBe(0);
  expect(packing("nested","maximum").result.delta).toBe(48);
  expect(packing("nested","mean").result.delta).toBe(24);
  expect(packing("nested","change").result.delta).toBe(48);
});

it("computes the exact block order count for 64 changes without flattening or sampling",()=>{
  const paths=Array.from({length:64},(_,i)=>i.toString(2).padStart(6,"0").split("").map(bit=>bit==="0"?"left":"right").join("."));
  const p=orderPlan(paths,"nested");
  expect(p.orders).toBe((2n**63n).toString());
  expect(p.masks).toHaveLength(2732);
  expect(new Set(p.masks).size).toBe(2732);
  const values=p.masks.map(x=>Number(x===p.masks[1]));
  const a=allocation(p,values);
  expect(a.rows.filter(v=>v.children===0).every(v=>v.contribution===1/64)).toBe(true);
  expect(a.pairs.find(pair=>!pair.parent)?.value).toBe(1);
  expect(a.error).toBe(0);
  expect(members(p,1)).toEqual(paths);
  expect(()=>orderPlan(paths,"flat")).toThrow(/move together/);
  expect(()=>orderPlan([...paths,"tail"],"nested")).toThrow(/64/);
  expect(()=>orderPlan(["a","a.b"],"nested")).toThrow(/paths/);
  expect(()=>allocation(p,values.slice(1))).toThrow(/finite/);
  expect(()=>allocation(p,values.map(()=>Infinity))).toThrow(/finite/);
});

it("keeps independent and dummy effects unchanged and exposes reversals without claiming a sign",()=>{
  const keys=["team.a","team.b","c","dummy"];
  for (const grouping of ["nested","flat"] as const) {
    const p=orderPlan(keys,grouping);
    const values=p.masks.map((_,i)=>{
      const keys=members(p,i);
      const n=(key:string)=>Number(keys.includes(key));
      return 12+2*n("c")+n("team.a")*(1-3*n("team.b"));
    });
    const result=allocation(p,values);
    expect(result.rows.find(r=>r.path==="dummy")).toMatchObject({min:0,max:0,contribution:0});
    expect(result.rows.find(r=>r.path==="c")?.contribution).toBeCloseTo(2);
    expect(result.rows.find(r=>r.path==="team.a")).toMatchObject({min:-2,max:1});
    expect(result.rows.find(r=>r.path==="team.a")?.contribution).toBeCloseTo(-.5);
    expect(result.pairs.find(p=>p.left==="team.a" && p.right==="team.b")?.value).toBeCloseTo(-3);
    expect(result.error).toBeLessThan(1e-12);
  }
});

it("preserves installed overrides and checks a complete packet against an independently replayed request",async()=>{
  const a=assemble(packingNetwork());
  const r=packing();
  const draft=assemble(applySettings(a,packingChanges.changes));
  expect(draft.controls.get("east.check.limit")).toBe(14);
  expect(draft.controls.get("west.check.limit")).toBe(12);
  expect(a.controls.get("east.check.limit")).toBe(8);
  const saved=await packet(a,r);
  const verified=await packet(assemble(structuredClone(a.book)),packing());
  expect(matches(verified,JSON.parse(JSON.stringify(saved)))).toBe(true);
  expect(saved.external_action_authorized).toBe(false);
  expect(matches(verified,{...saved,external_action_authorized:true})).toBe(false);
  expect(matches(verified,{...saved,request:"none"})).toBe(false);
  expect(matches(verified,await packet(a,packing("flat")))).toBe(false);
  expect(matches(verified,await packet(assemble({...a.book,seed:12}),r))).toBe(false);
  r.cases.at(-1)!.value++;
  expect(matches(verified,await packet(a,r))).toBe(false);
});

it("holds unstable or invalid combinations, with no partial attribution",()=>{
  const a=assemble(balance("Inventory"));
  const spec={target:"level",changes:{rate:12,duration:6}};
  const ok=runComparison(a,spec);
  expect(ok.status).toBe("complete");
  const drift=runComparison(a,{...spec,tolerance:0});
  expect(drift).toMatchObject({status:"held",reason:"drift",count:1,active:[]});
  expect(drift).not.toHaveProperty("result");
  const invalid=runComparison(a,{...spec,changes:{...spec.changes,duration:0}});
  expect(invalid).toMatchObject({status:"held",reason:"calculation",active:["duration","rate"]});
  expect(invalid).not.toHaveProperty("result");
  const b=book(2,.125,"hour",component("cistern","Cistern","A reservoir.",
    [constant("rate","Drain",1,"item/hour"),stock("tank","Tank",4,"item",true),
      flow("runoff","Drain","rate","item/hour"),outside()],carry("tank","runoff","outside")));
  expect(runComparison(assemble(b),{target:"tank",changes:{rate:5}}))
    .toMatchObject({status:"held",reason:"negative",active:["rate"],case:{flags:{negative:1}}});
  const big=packingNetwork();
  big.time.dt=.001;
  expect(runComparison(assemble(big),packingChanges)).toMatchObject({status:"held",reason:"limit",count:0});
});

it("checks the target and request schema before queuing work",()=>{
  const a=assemble(packingNetwork());
  for (const partial of [{target:"supply"},{target:"missing"},{changes:{}},{changes:{"carrier.limit":16}},
    {changes:{"east.ready":8}},{changes:{"carrier.limit":Number.NaN}},{tolerance:1},{trusted:true},
    {exercise:"missing"},{hierarchy:"auto"},{reading:"median"}])
    expect(()=>prepare(a,{...packingChanges,...partial})).toThrow();
  expect(()=>allocation(orderPlan(["x"],"nested"),[-1e308,1e308])).toThrow(/numeric/);
});

it("pages the exact evidence behind one local contribution and binds it to the model and request",async()=>{
  const a=assemble(packingNetwork());
  const ask=async (q:Record<string,unknown>,offset=0,limit=6)=>JSON.parse(JSON.stringify(await explainChange(a,{preset:"packing",...q},offset,limit)));
  const {request,source}=await ask({show:"quote"});
  const part=await ask({show:"parts",expected:request,path:"east"},0,1);
  expect(part).toMatchObject({total:2,next:1,request,source,external_action_authorized:false});
  expect(part.items[0].path).toBe("east.check");
  const context=await ask({show:"context",expected:request,path:"east.check"},0,12);
  expect(context.items.reduce((s:number,e:{weight:number;effect:number})=>s+e.weight*e.effect,0)).toBeCloseTo(20/3);
  expect((await ask({show:"pairs",expected:source,path:"east"})).items[0].value).toBeCloseTo(40/3);
  expect(await ask({show:"case",at:1})).toMatchObject({value:176,total:5});
  expect((await ask({show:"trace",path:"east"},32)).items[0]).toMatchObject({t:8,baseline:128,changed:176});
  expect(await explainChange(a,{show:"settings",expected:source})).toMatchObject({total:5});
  for (const q of [{spec:packingChanges},{show:"case",at:24},{show:"case"},{show:"trace"},{path:"carrier"},
    {show:"parts",path:"none"},{show:"pairs",expected:"fcq_"+"2".repeat(64)},{at:1},{show:"targets"}])
    await expect(ask(q)).rejects.toThrow();
  await expect(explainChange(assemble({...a.book,seed:7}),{preset:"packing"})).rejects.toThrow();
  await expect(explainChange(a,{spec:{...packingChanges,hierarchy:"flat"},expected:request})).rejects.toThrow();
});

it("expands a shared definition change into installed differences and respects each local override",()=>{
  const a=assemble(packingNetwork());
  const alt=applySettings(a,{"east.check.limit":8,"west.pack.limit":11});
  const limit=alt.definitions.find(d=>d.id==="station")!.parts[0];
  if (limit.kind!=="constant") throw Error("Expected a constant.");
  limit.value=9;
  const changes=installedDifferences(a,alt);
  expect(changes).toEqual({"east.pack.limit":9,"west.check.limit":9,"west.pack.limit":11});
  expect(a.controls.get("east.pack.limit")).toBe(8);
  expect(()=>installedDifferences(a,{...alt,seed:99})).toThrow(/structure/);
  expect(()=>installedDifferences(a,a.book)).toThrow(/match/);
  expect(()=>installedDifferences(a,{...alt,time:{...alt.time,dt:.5}})).toThrow(/clock/);
  const ship=alt.definitions[0].parts.find(p=>p.id==="ship");
  if (ship?.kind!=="flow") throw Error("Expected a flow.");
  ship.equation="carrier.room";
  expect(()=>installedDifferences(a,alt)).toThrow();
});
