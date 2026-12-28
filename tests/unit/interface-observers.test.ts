// @vitest-environment node
import { expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { deskBench } from "@/domain/studio/examples/desks";
import { inspectSide } from "@/domain/studio/interfaces/model";
import { compare } from "@/domain/studio/interfaces/compare";
import { type Machine } from "@/domain/studio/interfaces/machine";
import { access, mermaid, profileId, readHistory, reduce } from "@/domain/studio/interfaces/reduce";

const lab=assemble(deskBench());
const desk=(path:string)=>inspectSide(lab,path,"boundary").machine;
it("exposes identical public profiles for different private preparations and no private names",async()=>{
  const left=reduce(desk("standard"));
  const right=reduce(desk("checked"));
  expect(left.raw).toBe(3);
  expect(right.raw).toBe(4);
  expect(left.profile).toEqual(right.profile);
  expect(await profileId(left.profile)).toBe(await profileId(right.profile));
  expect(JSON.stringify(right.profile)).not.toContain("prepare");
  expect(mermaid(right.profile)).toContain("S2 --> S1 : input cancel (always)");
  expect(await profileId(right.profile)).not.toBe(await profileId(reduce(desk("express")).profile));
  const r=reduce(desk("express")).profile;
  expect(readHistory(r,["#wait","submit","cancel"])).toMatchObject({conditional:[2],ended:false,state:0});
  expect(readHistory(r,["submit","approve","submit"])).toMatchObject({stop:{i:2,event:"submit",reason:"unavailable"}});
  expect(readHistory(reduce(desk("polling")).profile,["submit","#spin","cancel"])).toMatchObject({
    ended:true,stop:{reason:"after_end",i:2}
  });
});
it("merges an unobservable alternation, then propagates a changed reply all the way back",()=>{
  function ring(count:number):Machine {
    return {
      ports:[{id:"tick",name:"Tick",role:"input"},{id:"notify",name:"Notify",role:"reply"}],
      nodes:Array.from({length:count},(_,i)=>({terminal:false,out:[{from:i,to:(i+1)%count,action:0}]})),
    };
  }
  const clock=ring(4096);
  const x=reduce(clock);
  expect(x.profile.states).toHaveLength(1);
  expect(x.groups[0]).toHaveLength(4096);
  expect(x.profile).toEqual(reduce(ring(1)).profile);
  clock.nodes.at(-1)!.out.push({from:4095,to:0,action:1});
  const y=reduce(clock);
  expect(y.profile.states).toHaveLength(4096);
  expect(readHistory(y.profile,access(y,4095)).state).toBe(4095);
  expect(()=>reduce({...clock,truncated:"nodes"})).toThrow(/limit/);
});
it("keeps exactly the classes distinguished by the peer checker on every two-state design",()=>{
  const machines:Machine[]=Array.from({length:729},(_,code)=>({
    ports:[{id:"a",name:"A",role:"input"},{id:"b",name:"B",role:"reply"},{id:"c",name:"C",role:"private"}],
    nodes:[0,1].map(from=>({
      terminal:false,out:[0,1,2].flatMap(action=>{
        const to=Math.floor(code/3**(3*from+action))%3-1;
        return to<0?[]:[{from,to,action}];
      })
    }))
  }));
  const groups=new Map<string,Machine>();
  for(const m of machines) {
    const a=reduce(m);
    for(const n of a.profile.states.keys())expect(readHistory(a.profile,access(a,n)).state).toBe(n);
    const id=JSON.stringify(a.profile);
    const first=groups.get(id);
    if(first){
      if(compare(first,m,"peer").status!=="refines")throw Error("Merged distinct observers");
    } else {
      for(const other of groups.values())if(compare(other,m,"peer").status==="refines")throw Error("Missed equivalence");
      groups.set(id,m);
    }
  }
  expect(groups.size).toBeGreaterThan(100);
},30000);
