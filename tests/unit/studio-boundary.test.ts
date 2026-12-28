import { amount, bands, collapse, layoutBands } from "@/domain/studio/boundary/bands";
import { balanceCsv, balanceFile, treeDelta } from "@/domain/studio/boundary/record";
import { describe, expect, it } from "vitest";
import { simulate } from "@/domain/dynamics/simulate";
import { assemble } from "@/domain/studio/assemble";
import { audit } from "@/domain/studio/boundary/audit";
import { inspectBalance } from "@/domain/studio/boundary/agent";
import { accounts, checkSelection, choose, covers } from "@/domain/studio/boundary/catalog";
import { evaluate } from "@/domain/studio/evaluate";
import { EXAMPLES, example } from "@/domain/studio/examples";
import { book, carry, component, constant, flow, outside, stock } from "@/domain/studio/examples/helpers";

function model(name="motors") {
  const a=assemble(example(name));
  const report=evaluate(a,{},false,"trace");
  const q=choose(a,"");
  return {a,report,run:report.run,q};
}

describe("Multiscale balances",()=>{
  it("separates fleet performance from local and global conservation",()=>{
    const {a,run,q,report}=model();
    expect(a.scopes.size).toBe(9);
    expect(report.negatives).toEqual([]);
    expect(report.passed).toBeLessThan(report.tested);
    const result=audit(run,q,"");
    const t=result.totals;
    expect(t.consistent).toBe(true);
    expect(t.in).toBeCloseTo(21,10);
    expect(t.out).toBeCloseTo(24.563,3);
    expect(t.peak).toBeLessThan(1e-9);
    expect(result.links).toBe(15);
    expect(result.entries.filter(e=>e.kind==="stock")).toHaveLength(9);
    expect(result.entries.filter(e=>e.kind==="transit")).toHaveLength(8);
    expect(result.sections.filter(s=>s.crossing!=="internal")).toHaveLength(3);
    for(const [i,v] of run.transit.entries())expect(result.history.transit[i]).toBeCloseTo(v,10);
    expect(result.history.transit[0]).toBeGreaterThan(0);
    expect(run.material!.movement[q.channels[0].sent]).toHaveLength(560);
    expect(evaluate(a,{},false,true).run.material).toBeUndefined();
    for(const c of q.channels)for(const id of [c.sent,c.received]){
      expect(run.material!.movement[id].reduce((s,x)=>s+x,0)).toEqual(run.transfers![id]);
    }
  });
  it("tracks each side of a delayed transfer at its true installed boundary",()=>{
    const {run,q}=model("water");
    const t=audit(run,q,"").totals;
    expect(t.in).toBeCloseTo(8880,7);
    expect(t.out).toBeCloseTo(9000,7);
    expect(t.delta).toBeCloseTo(-120,8);
    expect(t.visible).toBeCloseTo(-75.70451,4);
    expect(t.transit).toBeCloseTo(-44.29549,4);
    const source=audit(run,q,"source"),destination=audit(run,q,"delivery");
    expect(source.sections.find(s=>s.flow==="transfer")).toMatchObject({stage:"send",crossing:"leave"});
    expect(destination.sections.find(s=>s.flow==="transfer")).toMatchObject({stage:"receive",crossing:"enter"});
    const combined=audit(run,q,"source",0,run.times.length-1,["delivery"]);
    expect(combined.totals.delta).toBeCloseTo(t.visible,8);
    expect(combined.totals.out-combined.totals.in).toBeCloseTo(-t.visible,8);
    expect(combined.totals.transit).toBe(0);
    expect(combined.totals.consistent).toBe(true);
  });
  it("conserves disjoint unions, adjacent time windows and merged internal links",()=>{
    const {a,run,q}=model();
    const cut=(path:string,also:string[]=[])=>audit(run,q,path,160,320,also);
    const east=cut("depot.east"),west=cut("depot.west");
    const both=cut("depot.east",["depot.west"]);
    expect(both.entries).toHaveLength(8);
    expect(both.totals.delta).toBeCloseTo(65.0735,3);
    expect(both.totals.delta).toBeCloseTo(east.totals.delta+west.totals.delta,9);
    expect(checkSelection(a,"depot.east",["depot.west"])).toEqual(["depot.east","depot.west"]);
    expect(()=>checkSelection(a,"depot",["depot.east"])).toThrow(/disjoint/);
    expect(()=>checkSelection(a,"depot",["depot"])).toThrow(/disjoint/);
    expect(()=>checkSelection(a,"",["depot.west"])).toThrow(/disjoint/);
    expect(()=>checkSelection(a,"north")).toThrow(/installed/);
    expect(()=>choose(a,"fleet","not_a_stock")).toThrow(/stock/);
    const bench=cut("depot.east.bench"),test=cut("depot.east.test");
    const pair=cut("depot.east.bench",["depot.east.test"]);
    expect(pair.totals.delta).toBeCloseTo(bench.totals.delta+test.totals.delta,9);
    expect(pair.totals.delta+east.totals.transit).toBeCloseTo(east.totals.delta,9);
    const depot=cut("depot");
    // The shipping stock and both cells include the endpoints of two direct releases.
    expect(depot.sections.filter(s=>s.stage==="direct"&&s.crossing==="internal")).toHaveLength(2);
    const left=audit(run,q,"depot",160,240),right=audit(run,q,"depot",240,320);
    expect(left.totals.closing).toEqual(right.totals.opening);
    for(const key of ["visible","transit","in","out","delta"] as const)
      expect(left.totals[key]+right.totals[key]).toBeCloseTo(depot.totals[key],9);
  });
  it("reports reverse traffic and direct stock changes separately",()=>{
    const a=assemble({...book(3,1,"day",component("test","Test","Signed transfers",
      [stock("level","Level",4,"kg"),outside(),constant("rate","Rate",1,"kg/day"),
        flow("net","Net rate","rate * (1 - 2 * pulse(1, 1))","kg/day")],
      carry("outside","net","level"))),method:"euler"});
    const q=choose(a,"");
    const run=simulate(a.root.graph,{traceTransfers:true,impulse:{step:2,changes:{level:-3}},
      sample:(_t,k)=>({rates:{level:k===2?2:0}})});
    const result=audit(run,q,"");
    expect(result.totals).toMatchObject({opening:4,in:2,out:1,added:2,removed:3,adjustment:-1,closing:4,consistent:true});
    expect(result.sections[0].moved).toEqual({forward:2,reverse:1,net:1});
    expect(audit(run,q,"",1,2).totals).toMatchObject({adjustment:-3,delta:-4,consistent:true});
    expect(audit(run,q,"",2,3).totals).toMatchObject({adjustment:2,delta:3,consistent:true});
    const atStart=evaluate(a,{},false,"trace",undefined,{step:0,changes:{level:-7}});
    expect(audit(atStart.run,q,"").totals).toMatchObject({opening:-3,adjustment:0,closing:-2,consistent:true});
  });
  it("never lets offsetting mistakes or a correct final reading hide an error",()=>{
    const {run,q}=model();
    run.series["depot.west.test.queue"][9]+=2;
    run.series["depot.east.test.queue"][9]-=2;
    const result=audit(run,q,"");
    expect(result.totals.peak).toBeLessThan(1e-8);
    expect(result.totals.consistent).toBe(false);
    const errors=result.entries.filter(e=>!e.consistent);
    expect(errors).toHaveLength(2);
    expect(errors.every(e=>e.at===9)).toBe(true);
    expect(errors[0].error).toBeCloseTo(2,9);
    const {run:r,q:g}=model("water");
    const delayed=g.channels.find(c=>c.transit)!;
    r.material!.stored[delayed.received][4]+=.375;
    const inventory=audit(r,g,"");
    expect(inventory.totals.peak).toBeCloseTo(.375,9);
    expect(inventory.totals.at).toBe(4);
    expect(inventory.totals.consistent).toBe(false);
    expect(audit(r,g,"delivery").totals.consistent).toBe(true);
    const direct=g.channels.find(c=>!c.transit)!;
    r.material!.movement[direct.received][12]+=1;
    expect(audit(r,g,"",10,15).totals).toMatchObject({linkGap:1,consistent:false});
    r.material!.movement[direct.sent][11]=NaN;
    expect(()=>audit(r,g,"")).toThrow(/finite/);
    delete r.material!.movement[direct.sent];
    expect(()=>audit(r,g,"")).toThrow(/leg/);
  });
  it("keeps undeclared and dimensionless counters local and normalizes named units",()=>{
    const a=assemble(book(1,.1,"day",component("parts","Separate","Independent quantities",[
      stock("water","Water",1,"kg"),stock("air","Air",3,"kg*day/day"),stock("weight","Volume",5,"m^3"),
      stock("first","Index",6,"1"),stock("second","Index",7,"1"),
      {kind:"stock",id:"untyped",name:"Unspecified",initial:"8"},
      {kind:"stock",id:"another",name:"Unspecified",initial:"9"}
    ])));
    expect(accounts(a)).toHaveLength(6);
    expect(choose(a,"","air").stocks.map(s=>s.path)).toEqual(["water","air"]);
    expect(choose(a,"","another")).toMatchObject({typed:false,unit:"unspecified"});
  });
  it("rejects incomplete records, empty windows and boundaries without stores",()=>{
    const {a,run,q}=model("water");
    expect(()=>audit(evaluate(a).run,q,"")).toThrow(/tracing/);
    for(const [first,last] of [[3,3],[4,2],[0,.25],[-1,8],[1,run.times.length]])
      expect(()=>audit(run,q,"",first,last)).toThrow(/interval/);
    expect(()=>audit(run,q,"dispatch")).toThrow(/no inventory/);
    expect(()=>choose(a,"dispatch")).toThrow(/stock/);
  });
  it("closes the complete library and partial windows at every installed scale",()=>{
    let count=0;
    for(const item of EXAMPLES){
      const a=assemble(item.build()),{run}=evaluate(a,{},false,"trace");
      for(const q of accounts(a))for(const path of a.scopes.keys()){
        if(!covers(q,path))continue;
        const end=run.times.length-1;
        for(const [lo,hi] of [[0,end],[3,Math.min(end,21)]])if(hi>lo){
          expect(audit(run,q,path,lo,hi).totals.consistent,item.id+" "+path+" "+q.anchor).toBe(true);
          count++;
        }
      }
    }
    expect(count).toBeGreaterThanOrEqual(358);
  },30000);
});

describe("Small, repeatable agent queries",()=>{
  it("reuses the same selection, catches changed inputs and pages by local step",async()=>{
    const a=assemble(example("motors"));
    const params={path:"depot.east",balance:{also:["depot.west"],first:160,last:320}};
    const result=await inspectBalance(a,params);
    if(!("consistent" in result))throw Error();
    expect(JSON.stringify(result).length).toBeLessThan(950);
    expect(result).toMatchObject({consistent:true,time:[4,8,"day"],stores:8,interval:[160,320],crossings:6});
    const opts={...params,balance:{...params.balance,expected:result.id,view:"history"},limit:2,offset:2};
    const page=await inspectBalance(a,opts);
    if(!("columns" in page))throw Error();
    expect(page).toMatchObject({total:161,next:4});
    expect(page.items[0][0]).toBe(162);
    await expect(inspectBalance(a,{...opts,settings:{"depot.split":.4}})).rejects.toThrow(/changed/);
    await expect(inspectBalance(a,{...opts,balance:{...opts.balance,last:321}})).rejects.toThrow(/changed/);
    for(const view of ["stores","links","crossings"]){
      expect(await inspectBalance(a,{...opts,balance:{...opts.balance,view}})).toMatchObject({next:4,id:result.id});
    }
    expect(await inspectBalance(a,{balance:{view:"quantities"}})).toMatchObject({total:1,items:[{unit:"motor",stocks:9,transit:8}]});
    await expect(inspectBalance(a,{balance:{view:"quantities",first:0}})).rejects.toThrow(/before/);
    await expect(inspectBalance(a,{balance:{start:3}})).rejects.toThrow();
    await expect(inspectBalance(a,{balance:{},offset:2})).rejects.toThrow(/Paging/);
  });
});

describe("A signed visual account",()=>{
  it("keeps the same scale through folding and leaves distinct source and destination bands",()=>{
    const {run,q}=model();
    for(const scope of ["","fleet","depot","depot.east","depot.east.test"]){
      const b=audit(run,q,scope,130,290);
      const {left,right}=bands(b);
      expect(amount(left)).toBeCloseTo(b.totals.opening+b.totals.in,9);
      expect(amount(right)).toBeCloseTo(b.totals.closing+b.totals.out,9);
      if(!scope)expect(right.map(r=>r.name)).toContain("West · Retired");
      expect(amount(left)).toBeCloseTo(amount(right),9);
      expect(amount(collapse(right,2))).toBeCloseTo(amount(left),9);
      const scale=80/amount(left);
      for(const rows of [layoutBands(left,360,scale),layoutBands(right,360,scale)]){
        expect(rows.reduce((s,item)=>s+item.size,0)).toBeCloseTo(80,10);
        expect(rows[0].middle).toBeCloseTo(140,9);
        expect(rows.at(-1)!.top+rows.at(-1)!.size).toBeLessThan(360);
      }
    }
  });
  it("reflects negative inventory to the opposite side without hiding it",()=>{
    const a=assemble(book(1,.05,"day",component("field","Field","Deficit",
      [stock("gap","Gap",-1,"m"),constant("rate","Change",4,"m/day"),flow("direct","Supply","rate","m/day"),outside()],
      carry("outside","direct","gap"))));
    const q=choose(a,""),{run}=evaluate(a,{},false,"trace");
    const {left,right}=bands(audit(run,q,""));
    expect(amount(left)).toBeCloseTo(4,9);
    expect(amount(right)).toBeCloseTo(4,9);
    expect(right.find(r=>r.name==="Negative stock · start")?.amount).toBe(1);
    expect(right.find(r=>r.name==="Stock")?.amount).toBeCloseTo(3,9);
  });
  it("reproduces a calculation, aggregates all installed levels and exports numeric CSV",async()=>{
    const {a,run,q}=model();
    const points=treeDelta(run,q,130,290);
    for(const [path,value] of points)expect(value).toBeCloseTo(audit(run,q,path,130,290).totals.delta,9);
    expect(points.size).toBe(a.scopes.size);
    const b=audit(run,q,"depot",130,290);
    const csv=balanceCsv(b).trim().split("\r\n");
    expect(csv).toHaveLength(162);
    expect(csv.slice(1).every(s=>s.split(",").length===8&&s.split(",").every(x=>Number.isFinite(Number(x))))).toBe(true);
    const record=await balanceFile(a,b);
    const request={path:"depot",balance:{first:130,last:290}};
    const reply=await inspectBalance(a,request);
    expect(reply).toMatchObject({source:JSON.parse(record).source,id:JSON.parse(record).id});
    const copy=model();
    expect(await balanceFile(copy.a,audit(copy.run,copy.q,"depot",130,290))).toBe(record);
    expect(await balanceFile(a,audit(run,q,"depot",130,291))).not.toBe(record);
  });
});
