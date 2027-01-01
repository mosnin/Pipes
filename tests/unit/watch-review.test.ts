import {it,expect} from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { sorter } from "@/domain/studio/examples/sorter";
import { evaluate, follow, packet, packetLimit, reopen } from "@/domain/studio/watch/report";
import { audit } from "@/domain/studio/watch/policy";

it("rederives the cost evidence even when the selected controller does not change",async()=>{
  const a=assemble(sorter());
  const seed=evaluate(a);
  const data=evaluate(a,{...seed.plan,mask:seed.design.selected!.mask});
  const r=await packet(a,data),raw=JSON.stringify(r);
  expect((await reopen(a,raw)).file).toEqual(r);
  if(data.x.status!=="ready")throw new Error("Expected a checked controller.");
  const alt=evaluate(a,{...data.plan,options:data.plan.options.map(i=>({...i,cost:i.cost*2}))});
  const other=await packet(a,alt);
  expect(other.expected).not.toBe(r.expected);
  expect(other.device).toBe(r.device);
  for(const change of [
    {design:{...r.design,tests:[]}},
    {expected:other.expected},
    {device:other.expected},
    {source:"missing"},
    {external_action_authorized:true},
    {plan:{...r.plan,options:[...r.plan.options,r.plan.options[0]]}},
    {plan:{...r.plan,fixed:{events:["advance"],fields:[]}}},
    {plan:{...r.plan,mask:-1}},
    {plan:{...r.plan,fixed:{events:[],fields:["missing"]}}},
    {result:{...r.result,status:"impossible"}},
    {unknown:true}
  ])await expect(reopen(a,JSON.stringify({...r,...change}))).rejects.toThrow();
  await expect(reopen(a,"!".repeat(packetLimit+1))).rejects.toThrow();
  const deep="[".repeat(11000)+"0"+"]".repeat(11000);
  await expect(reopen(a,raw.slice(0,-1)+',"extra":'+deep+'}')).rejects.toThrow(/Invalid sensor review/);
  const next=sorter();
  next.definitions[0].name+=" revision";
  await expect(reopen(assemble(next),raw)).rejects.toThrow(/original system/);
});

it("checks actual readouts, withheld events and every row in the exported controller",()=>{
  const a=assemble(sorter());
  const seed=evaluate(a);
  const {x,p}=evaluate(a,{...seed.plan,mask:seed.design.selected!.mask});
  if(x.status!=="ready")throw new Error("Missing policy");
  const d=x.device;
  expect(follow(d,[{event:"arrive_nw",values:["first","first"]}])).toEqual({memory:[0],failed:0});
  const first=d.memory[0].on[0];
  const next=d.memory[first.to].on[0];
  expect(follow(d,[first.reading,next.reading])).toEqual({memory:[0,first.to,next.to]});
  for(const mutate of [
    (r:typeof d)=>r.memory.push(r.memory[0]),
    (r:typeof d)=>r.memory[0].on.push(structuredClone(first)),
    (r:typeof d)=>r.memory[0].on.reverse().pop(),
    (r:typeof d)=>r.memory[0].on[0].reading.values.reverse().push("no"),
    (r:typeof d)=>{r.memory[0].on[0].to=999;},
    (r:typeof d)=>{r.memory[0].on[0].to=r.memory[0].on[1].to;},
    (r:typeof d)=>{r.memory[0].command="arrive_nw";},
    (r:typeof d)=>{r.memory[next.to].command=null;}
  ]){
    const r=structuredClone(d);
    mutate(r);
    expect(audit(p,r)).toBeUndefined();
  }
});
