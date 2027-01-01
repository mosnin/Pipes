// @vitest-environment node
import {it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {indexStructure} from "@/domain/studio/structure/tree";
import {inspectStructure} from "@/domain/studio/structure/report";
import {studyPorts} from "@/domain/studio/ports/study";
import {exportRules,exportPorts,restorePorts} from "@/domain/studio/ports/report";

const a=assemble(example("water"));
const base={focus:"delivery",fromPort:"depth",toPort:"stored"};
const ports={...base,rules:[{from:"depth",to:"stored",expect:"no-return" as const}]};
const v=studyPorts(indexStructure(a,"influence"),"",ports);

it("rebuilds every cell, crossing and verdict and rejects edits to a frozen run",async()=>{
  const file=await exportPorts(v);
  const load=(x:unknown)=>restorePorts(a,"","source",JSON.stringify(x));
  expect((await load(file)).view.summary).toEqual(v.summary);
  const {result}=file;
  for(const altered of [
    {...file,extra:1},{...file,source:"fs_"+"0".repeat(64)},{...file,external_action_authorized:true},
    {...file,result:{...result,matrix:result.matrix.slice(1)}},
    {...file,result:{...result,outside:{...result.outside,wires:[[20,"exit"]]}}},
    {...file,result:{...result,copies:result.copies.slice(1)}},
    {...file,settings:{...file.settings,direction:"wiring"}}
  ])await expect(load(altered)).rejects.toThrow();
  await expect(restorePorts(a,"","",(" ").repeat(2097153))).rejects.toThrow(/2 MiB/);
});

it("reuses requirements across revisions after matching every port by ID, kind and unit",async()=>{
  const contract=exportRules(v);
  const source=example("water");
  const tank=source.definitions.find(d=>d.id==="tank")!;
  tank.name="Second revision";tank.ports.reverse();
  const b=assemble(source);
  const load=(file:unknown)=>restorePorts(b,"","source",JSON.stringify(file));
  const x=await load(contract);
  expect(x.reused).toBe(true);
  expect(x.view.summary).toMatchObject({different:1,status:"fail",selected:"none"});
  expect(x.view.selected.status).toBe("pass");
  await expect(load(await exportPorts(v))).rejects.toThrow(/original/);
  for(const override of [{id:"absent"},{kind:"info_in"},{unit:"mm"}]){
    const signature=contract.signature.map((r,i)=>i?r:{...r,...override});
    await expect(load({...contract,signature})).rejects.toThrow(/match/);
  }
  await expect(load({...contract,external_action_authorized:true})).rejects.toThrow();
  expect(()=>exportRules(studyPorts(indexStructure(b),"",base))).toThrow(/requirement/);
});

it("pages the same records by pin, finds exceptions and rejects changes of scope or direction",async()=>{
  const call=(q:object,offset=0)=>inspectStructure(a,"",{ports,...q},offset,1);
  const {source:expected,study:expectedStudy}=await exportPorts(v);
  const pins={expected,expectedStudy};
  expect(await call({})).toMatchObject({source:expected,study:expectedStudy,exits:1,returns:1,focusStatus:"fail"});
  const get=(section:string,offset=0)=>call({section,...pins},offset);
  expect(await get("bindings",1)).toMatchObject({total:4,next:2,items:[{id:"draw",effective:"delivery.volume"}]});
  expect(await get("pairs",14)).toMatchObject({total:16,items:[{from:"depth",to:"stored",relation:"external"}]});
  expect(await get("levels",1)).toMatchObject({items:[{level:1,path:"",nearest:true}]});
  expect(await get("copies")).toMatchObject({total:2,items:[{path:"source",status:"pass"}]});
  expect(await get("exceptions")).toMatchObject({total:1,items:[{path:"delivery",status:"fail"}]});
  expect(await get("checks")).toMatchObject({items:[{pass:1,fail:1,unknown:0}]});
  expect(await get("inside")).toMatchObject({total:0,excludedThrough:0});
  expect(await get("local-cut")).toMatchObject({total:0,cap:0,scope:"delivery"});
  expect(await get("host-cut")).toMatchObject({total:0,cap:0,scope:"delivery"});
  expect(await get("outside",4)).toMatchObject({total:5,items:[{phase:"return",rank:21}]});
  const contract=exportRules(v);
  expect(await get("contract")).toMatchObject({contract});
  expect(await call({ports:base,contract,...pins})).toMatchObject({study:expectedStudy});
  for(const bad of [
    {section:"outside"},{expected,section:"copies"},{expectedStudy,section:"pairs"},{...pins,commit:true},
    {...pins,ports:{...ports,focus:"source"}},{...pins,direction:"wiring"},{ports:{...ports,first:1}},
    {ports,contract},{ports:base,direction:"wiring",contract},{ports,to:"source"}
  ])await expect(call(bad)).rejects.toThrow();
});
