import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {indexStructure} from "@/domain/studio/structure/tree";
import {inspectStructure} from "@/domain/studio/structure/report";
import {analyzeRoutes} from "@/domain/studio/separation/study";
import {analyzeCauses} from "@/domain/studio/separation/causes";
import {prepareProtection} from "@/domain/studio/separation/plans";
import {twinSupply} from "@/domain/studio/separation/twins";
import {exportProtection,restoreProtection} from "@/domain/studio/separation/protection-report";

const a=assemble(example("transfers"));
const base={focus:"primary",to:"loss"};
const c=analyzeCauses(analyzeRoutes(indexStructure(a,"influence"),"",base),twinSupply.causes);
const x=prepareProtection(c,twinSupply.protection);
it("recalculates controls, shared costs, unresolved searches and counterexamples on import",async()=>{
  for(const study of [x,prepareProtection(c,{...x.options,branches:0}),prepareProtection(c,{...x.options,probes:2})]){
    const file=await exportProtection(study);
    const again=await restoreProtection(a,JSON.stringify(file));
    expect(again.plan).toEqual(study.plan);
    const {settings,result}=file;
    for(const mutation of [
      {...file,study:"fp_"+"9".repeat(64)},
      {...file,result:{...result,lower:500}},
      {...file,result:{...result,after:[]},external_action_authorized:true},
      {...file,settings:{...settings,protection:{...settings.protection,tolerance:-1}}},
      {...file,settings:{...settings,omit:[171]}},
      {...file,settings:{...settings,direction:"wiring"}},
      {...file,settings:{...settings,protection:{...settings.protection,controls:[]}}}
    ])await expect(restoreProtection(a,JSON.stringify(mutation))).rejects.toThrow();
    await expect(restoreProtection(assemble(example("drive")),JSON.stringify(file))).rejects.toThrow();
  }
});
it("separates route, change, obstacle and demand pages with stable pins",async()=>{
  const call=(fields:object,offset=0)=>inspectStructure(a,"",{...base,...twinSupply,...fields},offset,1);
  const {source:expected,study}=await exportProtection(x);
  const summary=await call({expected});
  if(!("study"in summary))throw Error("Expected plan summary");
  expect(summary.study).toBe(study);
  const pins={expected,expectedStudy:summary.study};
  expect(summary).toMatchObject({duties:3,protected:3,prevented:2,shielded:2,packed:7});
  expect(await call({...pins,section:"selection"},1)).toMatchObject({items:[{id:2,name:"Duplicate reserve meter"}],next:2});
  expect(await call({...pins,section:"controls"},5)).toMatchObject({items:[{id:5,wires:2,chosen:true}]});
  expect(await call({...pins,section:"obstacles"})).toMatchObject({total:5,next:1});
  expect(await call({...pins,section:"crossing",obstacle:0})).toMatchObject({total:3,items:[{rank:155}]});
  expect(await call({...pins,section:"events",obstacle:0})).toMatchObject({items:[{name:"Shared supply",prevented:true}]});
  expect(await call({...pins,section:"options",obstacle:0})).toMatchObject({total:4,items:[{id:0}]});
  expect(await call({...pins,section:"failures",duty:0})).toMatchObject({items:[{id:0,cost:8}]});
  expect(await call({...pins,section:"survivor",duty:0})).toMatchObject({total:12,next:1});
  expect(await call({...pins,section:"duties"},2)).toMatchObject({items:[{id:2,before:{verdict:"fail"},after:{verdict:"pass"}}]});
  for(const bad of [
    {},{expected,section:"selection"},{...pins,section:"controls",duty:1},{...pins,section:"coverage"},
    {...pins,section:"duties",obstacle:4},{...pins,section:"options",obstacle:4095},{...pins,section:"survivor",duty:9},
    {...pins,section:"charges"},{...pins,section:"events",obstacle:0,expectedStudy:"fp_"+"a".repeat(64)},
    {...pins,expected:"fs_"+"a".repeat(64)},{...pins,protection:{...x.options,also:[]}}
  ])await expect(call(bad)).rejects.toThrow();
});
it("rejects empty assignments, overlapping endpoints and ambiguous identifiers",()=>{
  for(const p of [{controls:[{name:"duplicate",cost:3}]},{controls:[x.problem.controls[1],x.problem.controls[1]]},
    {also:[{...base,tolerance:2}]},{also:[{focus:"primary",to:"primary.cooling",tolerance:3}]}])
    expect(()=>prepareProtection(c,{...twinSupply.protection,...p})).toThrow();
});
