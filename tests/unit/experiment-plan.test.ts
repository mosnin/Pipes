import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {rotatingDispatch} from "@/domain/studio/examples/handoff";
import {analyze,distance} from "@/domain/studio/diagnosis/model";
import {dispatchTests} from "@/domain/studio/diagnosis/sample";
import {classify,investigate,contains} from "@/domain/studio/diagnosis/evidence";
import {indices,optimize} from "@/domain/studio/diagnosis/choose";
import {pin,restore} from "@/domain/studio/diagnosis/record";
import {verifyOptimum} from "@/domain/studio/diagnosis/verify";
import {inspectSwitching} from "@/domain/studio/switching/agent";
import {unit} from "@/domain/studio/switching/interval";

const a=assemble(rotatingDispatch()),p=dispatchTests(),r=analyze(a,p);
const {choice}=r.study;
function observed(k:number){
  return Object.fromEntries(indices(choice.set).map(j=>[p.tests[j].id,r.predictions[k][j].estimate]));
}
describe("Experiments under grouped observation loss",()=>{
  it("keeps a reporting-only change in one group and verifies the cost of the best certified subset",()=>{
    expect(r.study).toMatchObject({subsets:512,exact:true,need:3,status:"ready"});
    expect(choice).toMatchObject({cost:12,pairs:9,minimum:3,size:5});
    expect(indices(choice.set)).toEqual([0,1,2,7,8]);
    expect(r.study.curve.map(v=>[v.cost,v.pairs])).toEqual([[0,0],[5,6],[10,8],[12,9]]);
    expect(r.predictions[0][0].estimate).toBeCloseTo(Math.exp(-1),12);
    expect(r.predictions[3][0].estimate).toBeCloseTo(Math.exp(-.5),12);
    expect(r.predictions[0][4].estimate).toBeCloseTo(-15*Math.exp(-2),12);
    expect(()=>verifyOptimum(r)).not.toThrow();
    expect(()=>verifyOptimum({...r,study:{...r.study,choice:{...choice,cost:11}}})).toThrow(/disagrees/);
    const empty=analyze(a,{...p,budget:0});
    expect(empty.study).toMatchObject({status:"over budget",choice:{size:0},full:{cost:12}});
    expect(classify(empty,{}).status).toBe("ambiguous");
  });
  it("separates a station outage from independent errors and retains a constructive ambiguity",()=>{
    for(const [missing,faulty,cost] of [[0,0,3],[1,0,7],[0,1,12]]){
      const answer=analyze(a,{...p,missing,faulty});
      verifyOptimum(answer);
      expect(answer.study.full?.cost).toBe(cost);
    }
    const harder=analyze(a,{...p,missing:1});
    verifyOptimum(harder);
    expect(harder.study.status).toBe("impossible");
    const j=harder.study.rows.findIndex(v=>indices(v.maximum).length<4);
    const gap=investigate(harder,j,true);
    expect(gap).toMatchObject({outcome:"confusable",guaranteed:3,maximum:3,needed:4});
    for(const action of ["missing","left","right"])expect(gap.actions.filter(t=>t.action===action)).toHaveLength(1);
    const one=analyze(a,{...p,fees:{},tests:p.tests.map(t=>({...t,station:"one"}))});
    expect(one.study.rows.every(v=>indices(v.maximum).length===1)).toBe(true);
    expect(one.study.status).toBe("impossible");
  });
  it("survives every single bad station and never presents an out-of-scope result as identified",()=>{
    for(const [i,d] of r.plan.designs.entries())for(const station of r.study.names){
      const x=observed(i);
      for(const t of r.plan.tests)if(t.station===station&&Object.hasOwn(x,t.id))x[t.id]=99;
      expect(classify(r,x)).toMatchObject({status:"identified",groups:[d.group]});
    }
    const data=observed(1);
    delete data.response;
    const fewer=classify(r,data);
    expect(fewer.lost).toEqual(["north"]);
    expect(fewer.read).toBe(3);
    expect(fewer.status).not.toBe("identified");
    expect(classify(r,{...observed(0),staffing:99,settle:99}).status).toBe("inconsistent");
    expect(()=>classify(r,{...data,nonsense:1})).toThrow(/selected/);
    expect(()=>classify(r,{recovery:Infinity})).toThrow();
  });
  it("keeps touching bands ambiguous and labels an unresolved endpoint",()=>{
    const bound=(lo:bigint,hi=lo)=>({lo:String(lo),hi:String(hi),estimate:0});
    const z=bound(0n);
    expect(distance(z,bound(unit),.5)).toBe("overlap");
    expect(distance(z,bound(unit+1n),.5)).toBe("separate");
    expect(distance(z,bound(unit,unit+1n),.5)).toBe("precision");
    expect(contains(bound(-unit),.5,-1.5)).toBe(true);
    expect(contains(bound(-unit),.5,-1.5000000000000002)).toBe(false);
    const sheet=optimize([{cost:0,station:"a"}],{},[{a:0,b:1,separate:0,maybe:1}],1,0);
    expect(sheet.status).toEqual("unresolved");
    expect(sheet.full).toBeUndefined();
  });
  it("requires the same experiment contract on both designs",()=>{
    const withTest=(test:Partial<typeof p.tests[number]>)=>()=>analyze(a,{...p,fees:{},tests:[{...p.tests[0],...test}]});
    expect(withTest({visits:[{mode:"work",duration:.2}]})).toThrow(/minimum/);
    expect(withTest({visits:[{mode:"staff",duration:1},{mode:"staff",duration:1}]})).toThrow(/handoff/);
    expect(withTest({input:"east.pool.none"})).toThrow(/physical stocks/);
    expect(withTest({pulse:0})).toThrow();
    expect(()=>analyze(a,{...p,tests:[p.tests[0],p.tests[0]]})).toThrow(/distinct/);
    expect(()=>analyze(a,{...p,designs:p.designs.slice(0,2)})).toThrow(/groups/);
    expect(()=>analyze(a,{...p,fees:{extra:1}})).toThrow(/fees/);
  });
  it("checks a saved request without collecting private readings",async()=>{
    const file=await pin(a,r),s=JSON.stringify(file);
    expect((await restore(a,s)).file.expected).toEqual(file.expected);
    expect(s).not.toContain("observations");
    for(const edit of [{...file,external_action_authorized:true},{...file,plan:{...file.plan,budget:3}},
      {...file,evidence:{...file.evidence,fake:1}},{...file,source:"fs_"+"c".repeat(64)}]){
      await expect(restore(a,JSON.stringify(edit))).rejects.toThrow();
    }
    await expect(restore(a," ".repeat(262145))).rejects.toThrow();
  });
  it("binds sparse agent pages, findings and audits to the source and prices",async()=>{
    const query={diagnose:"dispatch"};
    const req=(args:object,offset=0)=>inspectSwitching(a,{...query,...args},offset,2);
    const result=await req({}) as {expected:string};
    expect(result).toMatchObject({status:"ready",groups:4,covered:9,cost:12,external_action_authorized:false});
    expect(JSON.stringify(result).length).toBeLessThan(520);
    const {expected}=result;
    expect(await req({expected,show:"tests"},2)).toMatchObject({total:9,next:4});
    expect(await req({expected,show:"pairs"})).toMatchObject({total:9});
    expect(await req({expected,show:"audit"})).toMatchObject({checked:512});
    expect(await req({expected,show:"pair",pair:0})).toMatchObject({outcome:"distinct",total:5});
    const answers=await req({expected,show:"classify",observations:observed(4)});
    expect(answers).toMatchObject({groups:["combined"],status:"identified"});
    expect(JSON.stringify(answers)).not.toContain(String(observed(4).recovery));
    await expect(req({show:"tests"})).rejects.toThrow(/expected/);
    await expect(req({expected,diagnose:{...p,budget:12}})).rejects.toThrow(/changed/);
    await expect(req({expected,observations:{}})).rejects.toThrow(/classification/);
    await expect(req({expected,show:"tests"},9)).rejects.toThrow(/offset/);
  });
});
