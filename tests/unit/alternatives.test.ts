// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {sameContent} from "@/domain/studio/composition";
import {reviewDrafts} from "@/domain/studio/merge/sample";
import {scan} from "@/domain/studio/merge/review";
import {defaultMenu,masks,summarize,verdict,type Menu,type Trial} from "@/domain/studio/merge/alternatives";
import {explore,decision,projected} from "@/domain/studio/merge/search";
import {inspectMerge} from "@/domain/studio/merge/agent";
import {execute} from "@/components/studio/merge/worker";

function research(){
  const base=assemble(example("research"));
  const {left,right}=reviewDrafts(base);
  return [base,left,right] as [typeof base,typeof base,typeof base];
}
const groups=(...ids:string[])=>ids.map(id=>({edits:[id],cost:1}));
const two:Menu={checks:["events"],groups:groups("c2","c5")};

it("isolates two different interactions on the same saved revisions and rechecks every minimal proposal",async()=>{
  const inputs=research();
  const review=await scan(inputs);
  const study=await explore(inputs,review);
  expect(study).toMatchObject({best:2,lower:2,status:"minimum",complete:true,passed:9,failed:7,unresolved:0,minimums:4,tiedComplete:true});
  expect(study.options.map(x=>x.mask)).toEqual([3,6,9,12]);
  expect(study.cores.map(c=>[c.check,c.keep,c.minimal])).toEqual([
    ["capacity",5,true],["events",10,true],["signals",5,true],["targets",5,true]
  ]);
  expect(study.trials[0]).toMatchObject({over:1,examples:6,samples:78,misses:1});
  for(const entry of study.options){
    const action=decision(study,entry.mask,{});
    const next=await scan(inputs,action.picks);
    const [,l,r,c]=projected(inputs,{},study.menu,entry.mask);
    expect(sameContent(c.book,next.candidate!.book)).toBe(true);
    // The independently revised requests are compatible, but still
    // require explicit acknowledgment against the original intent.
    const simplified=await scan([inputs[0],l,r]);
    expect(sameContent(simplified.candidate!.book,c.book)).toBe(true);
    expect(simplified.outcome!.flags).toEqual([]);
    expect(next.outcome!.flags).toContain("Event behavior differs");
    expect(next.outcome!.flags).not.toContain("Resource limit exceeded");
    expect(next.outcome!.expected).not.toBe(review.outcome!.expected);
  }
  expect(()=>decision(study,1,{})).toThrow("listed");
},60000);

it("prices groups once, respects locks and distinguishes infeasibility from partial evidence",async()=>{
  const inputs=research(),review=await scan(inputs);
  const menu={...two,groups:[{edits:["c2","c3"],cost:4},{edits:["c5"],cost:1}]};
  const cost=await explore(inputs,review,menu);
  expect(cost).toMatchObject({best:1,lower:1,status:"minimum",complete:true,minimums:1});
  expect(decision(cost,cost.options[0].mask,{})).toMatchObject({withdraw:["c5"],picks:{c5:"base"}});
  expect(cost.options.map(t=>t.cost)).toEqual([1,4]);
  const locked=await explore(inputs,review,{...two,groups:[]});
  expect(locked).toMatchObject({status:"impossible",complete:true,cores:[{check:"events",keep:0}]});
  const empty=await explore(inputs,review,two,{work:0});
  expect(empty).toMatchObject({status:"incomplete",complete:false,lower:1,unresolved:3});
  const tie=await explore(inputs,review,two,{projections:1});
  expect(tie).toMatchObject({status:"minimum",tiedComplete:false,complete:false,best:1,lower:1,minimums:1});
  expect(tie.reference).not.toBe((await explore(inputs,review,two)).reference);
  const bounded=await explore(inputs,review,defaultMenu(review.rows,review.outcome!),{evaluations:0});
  expect(bounded.status).toBe("incomplete");
  expect(bounded.options).toHaveLength(0);
  const omitted=await explore(inputs,review,two,{bytes:0});
  expect(omitted.trials.filter(t=>t.bounded)).toHaveLength(3);
},30000);

it("accounts for a compensating change and never assumes a failing group stays failed",()=>{
  const menu:Menu={groups:groups("c1","c2","c3"),checks:["capacity"]};
  const trials:Trial[]=masks(menu.groups).map(t=>({...t,failed:t.mask===6?["capacity"]:[],unknown:[]}));
  expect(summarize(menu,trials)).toMatchObject({
    best:0,passed:7,failed:1,options:[{mask:0,cost:0,minimal:true}],
    cores:[{check:"capacity",keep:1,minimal:true,reversed:[4,2]}]
  });
  const next:Trial[]=masks(two.groups).map(t=>({...t,failed:t.mask===0?["events"]:[],
    unknown:t.mask===1?["events"]:[],...(t.mask===2?{invalid:"Missing binding"}:{})}));
  expect(summarize(two,next)).toMatchObject({best:2,lower:1,status:"incomplete",
    invalid:1,unknown:1,options:[{mask:3,minimal:false}],cores:[{minimal:false}]});
  expect(next.map(verdict)).toEqual(["failed","unknown","invalid","passed"]);
});

it("pins a narrow page to the exact choices, costs, checks and original review",async()=>{
  const [base]=research();
  const call=(q:object,offset=0)=>inspectMerge(base,{sample:"teams",...q},async()=>{throw Error("No reads");},offset,1);
  const original=await call({show:"alternatives",search:two});
  expect(original).toMatchObject({status:"minimum",minimums:2,total:4,interactions:1,alternatives:2,
    first:{mask:1,cost:1,withdraw:["c2"]},review_picks:{c2:"base"},draft_only:true});
  if(!("reference" in original))throw Error("Missing alternative evidence");
  const pin={reference:original.reference,expected:original.expected,search:two};
  expect(await call({...pin,show:"options"},1)).toMatchObject({total:2,items:[{mask:2,withdraw:["c5"]}]});
  expect(await call({...pin,show:"interactions"})).toMatchObject({items:[{check:"events",keep:["c2","c5"],minimal:true}]});
  expect(await call({...pin,show:"trials"})).toMatchObject({total:4,next:1,items:[{verdict:"failed"}]});
  await expect(call({show:"options",search:two})).rejects.toThrow("reference");
  await expect(call({...pin,show:"options",search:{...two,groups:groups("c5","c2")}})).rejects.toThrow("changed");
  await expect(call({...pin,show:"summary"})).rejects.toThrow("only");
  await expect(call({show:"alternatives",sample:"conflict"})).rejects.toThrow("Resolve");
  await expect(call({show:"alternatives",sample:undefined,left:"a",right:"b"})).rejects.toThrow("Pin");
},30000);

it("rechecks portable files and rejects malformed or overlapping groups",async()=>{
  const input=await execute({example:example("research"),conflict:false});
  const first=await execute({books:input.file.books,picks:{},search:two});
  const copy=await execute({text:JSON.stringify(first.file)});
  expect(copy.study?.reference).toEqual(first.study?.reference);
  expect(copy.study?.minimums).toBe(2);
  const changed={...first.file,study:{...first.file.study,reference:"fw_"+"0".repeat(64)}};
  await expect(execute({text:JSON.stringify(changed)})).rejects.toThrow("changed");
  const inputs=research(),review=await scan(inputs);
  for(const groups of [
    [{edits:["c2"],cost:0}],[{edits:["c2"],cost:1.1}],[{edits:["c2"],cost:1000001}],
    [{edits:[],cost:1}],Array(9).fill({edits:["c1"],cost:1})
  ])await expect(explore(inputs,review,{...two,groups})).rejects.toThrow("eight");
  for(const ids of [["c2","c2"],["c99"]])
    await expect(explore(inputs,review,{...two,groups:groups(...ids)})).rejects.toThrow("active change");
  await expect(explore(inputs,review,{...two,checks:["events","events"]})).rejects.toThrow("distinct");
  const used=await scan(inputs,{c2:"base"});
  await expect(explore(inputs,used,two)).rejects.toThrow("active change");
},30000);
