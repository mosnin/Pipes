// @vitest-environment node
import { describe, expect, it } from "vitest";
import { planOf,examples,type PlanInput } from "@/domain/cloud/plan";
import { instanceOf,outline,ports,composeSystems,revisedHierarchy,shape } from "@/domain/cloud/hierarchy";
import { compose } from "@/domain/cloud/synthesis";
import { pathsOf } from "@/domain/cloud/paths";
import { packet,versionInfo,type Version } from "@/domain/cloud/records";
import { startProject } from "@/domain/cloud/runtime";

const key=(n:number)=>"bp_"+n.toString(16).padStart(32,"0");
const shell={state:"published" as const,rev:1,createdAt:1,createdBy:"owner",pins:{}};
const title={name:"Review",goal:"Combine independent evidence"};
function source(tasks:PlanInput["tasks"],id=1):Version {
  return {...shell,id:key(id),plan:planOf({...title,tasks})};
}
const data=source([{id:"math",title:"Cost"},{id:"plan",title:"Plan"}]);
const downstream=source([{id:"first",title:"Check"},{id:"second",title:"Blind assessment"},
  {id:"end",title:"Reconcile",needs:["first","second"]}],2);
const parts=[{id:"data",version:data.id},{id:"judge",version:downstream.id}];
const build=(links:unknown[]=[])=>composeSystems({...title,wiring:{parts,links}},[downstream,data]);
const wired=()=>build([{from:"data",to:"judge",mode:"results",send:["math"],receive:["first"]}]);
const nested=():Version=>({...shell,id:key(3),...wired()});

describe("nested execution",()=>{
  it("requires explicit permission before sharing any exit result",()=>{
    const edge={from:"data",to:"judge"};
    const {plan,hierarchy}=build([edge]);
    expect(outline(plan,hierarchy).links).toEqual([{...edge,data:0,waits:4}]);
    expect(()=>build([{...edge,send:["math"]}])).toThrow(/no answers/);
  });

  it("gates on the entire source and delivers only requested answers",()=>{
    const {plan,hierarchy}=wired();
    expect(plan.tasks[2]).toMatchObject({needs:["part1_t1","part1_t2"],waitOnly:["part1_t2"]});
    expect(plan.tasks[3].waitOnly).toEqual(["part1_t1","part1_t2"]);
    expect(ports(plan)).toEqual({inputs:["part1_t1","part1_t2"],outputs:["part2_t3"]});
    const p=startProject({id:"case",input:"Goal",version:key(3)},{plan,actor:{type:"user",id:"me"},at:100});
    for (const id of ["part1_t1","part1_t2"]) {
      Object.assign(p.work[id],{phase:"done",charged:500,firstClaimedAt:10,finishedAt:25,result:id});
    }
    expect(packet(p,plan,"part2_t1",hierarchy).inputs).toEqual([{id:"part1_t1",output:"part1_t1"}]);
    expect(packet(p,plan,"part2_t2",hierarchy).inputs).toEqual([]);
    const view=outline(plan,hierarchy,"",p);
    expect(view.links).toEqual([{from:"data",to:"judge",data:1,waits:3}]);
    expect(view.children[0].observed).toMatchObject({done:2,state:"completed",spentMicros:1000,spanMs:15});
    expect(view.scope.observed?.usage).toBeUndefined();
    expect(view.scope.observed?.spentMicros).toBe(1000);
    expect(view.scope.nominalPathMs).toBe(90000);
  });

  it("keeps independent occurrences at every level with compact provenance",()=>{
    const child=nested();
    const spec={...title,wiring:{parts:["west","east"].map(id=>({id,version:child.id})),links:[{from:"east",to:"west",mode:"wait"}]}};
    const release={...shell,id:key(4),...composeSystems(spec,[child])};
    const {hierarchy:h,plan}=release;
    expect(shape(h)).toEqual({instances:6,depth:2});
    expect(release.sources).toEqual([child.id]);
    expect(plan.tasks.map(t=>t.id).slice(0,2)).toEqual(["part2_t1","part2_t2"]);
    expect(plan.tasks.find(t=>t.id==="part1_t1")?.waitOnly).toEqual(["part2_t5"]);
    expect(instanceOf(h,"part2_t3")).toMatchObject({path:"east.judge",version:key(2),task:"first"});
    expect(instanceOf(h,"part1_t3")?.path).toBe("west.judge");
    expect(outline(plan,h,"east").children.map(c=>c.path)).toEqual(["east.data","east.judge"]);
    expect(outline(plan,h,"east.judge").local[0]).toMatchObject({id:"part2_t3",local:"first"});
    expect(outline(plan,h).links).toEqual([{from:"east",to:"west",data:0,waits:2}]);
    expect(versionInfo(release)).not.toHaveProperty("hierarchy");
    expect(versionInfo(release).structure).toEqual({instances:6,depth:2});
    const changed=structuredClone(plan);
    changed.tasks[0].priorityMs=20;
    const adapted=revisedHierarchy(release,changed)!;
    expect(adapted.wiring).toBeUndefined();
    expect(adapted.frames.filter(f=>f.adapted).map(f=>f.path)).toEqual(["east","east.data"]);
    expect(revisedHierarchy(release,plan)).toBe(h);
    expect(()=>outline(plan,h,"unknown")).toThrow(/path/);
  });

  it("preserves controlled routes, role checks, conditional merges and local task references",()=>{
    const steps=examples["Support routing"].tasks;
    const routed=source([...steps,{id:"release",title:"Check reply",kind:"approval",needs:[steps.at(-1)!.id]},
      {id:"post",title:"Send approved reply",effect:"external",needs:["release"]}]);
    const copy={...title,wiring:{parts:["a","b"].map(id=>({id,version:routed.id})),links:[{from:"a",to:"b"}]}};
    const {plan,hierarchy}=composeSystems(copy,[routed]);
    expect(pathsOf(plan).length).toBe(9);
    expect(plan.tasks.filter(t=>t.merge)).toHaveLength(2);
    expect(plan.tasks.filter(t=>t.when).every(t=>t.when?.task.startsWith(t.id.slice(0,5)))).toBe(true);
    expect(new Set(plan.tasks.map(t=>t.id)).size).toBe(2*routed.plan.tasks.length);
    expect(outline(plan,hierarchy).scope).toMatchObject({approvals:2,effects:2});
    expect(()=>composeSystems({...copy,wiring:{parts:["a","b","c","d"].map(id=>({id,version:routed.id}))}},[routed])).toThrow(/32|paths/);
  });

  it("keeps component boundaries in a synthesized plan and its independent checks outside them",()=>{
    const child=nested();
    const result=compose({...title,systems:[child.id],checks:["Review numbers"],trials:48},[child]);
    const root=outline(result.plan,result.hierarchy);
    expect(root.children[0]).toMatchObject({tasks:5,path:"part1",version:child.id});
    expect(root.local[0].id).toBe("scope");
    expect(root.links).toContainEqual({from:"#scope",to:"part1",data:2,waits:0});
    expect(instanceOf(result.hierarchy,"part1_t1")?.path).toBe("part1.data");
  });

  it("rejects ambiguous or invalid boundaries before creating a release",()=>{
    const link={from:"data",to:"judge",mode:"results"};
    expect(()=>build([link,link])).toThrow(/one connection/);
    expect(()=>build([link,{from:"judge",to:"data"}])).toThrow(/Circular/);
    expect(()=>build([{...link,send:["missing"]}])).toThrow(/exit tasks/);
    expect(()=>build([{...link,receive:["end"]}])).toThrow(/entry tasks/);
    expect(()=>build([{...link,mode:"wait",send:["math"]}])).toThrow(/no answers/);
    const spec={...title,wiring:{parts}};
    expect(()=>composeSystems(spec,[data,{...downstream,state:"draft"}])).toThrow(/published/);
    expect(()=>composeSystems(spec,[data])).toThrow(/published/);
    expect(()=>composeSystems(spec,[{...data,pins:{flow:"1"}},{...downstream,pins:{flow:"2"}}])).toThrow(/different revisions/);
    const capped={...data,plan:{...data.plan,policy:{...data.plan.policy,attempts:1}}};
    expect(composeSystems(spec,[capped,downstream]).plan.policy.attempts).toBe(1);
    expect(()=>composeSystems({...spec,policy:{attempts:2}},[capped,downstream])).toThrow(/Retry limit/);
    expect(()=>composeSystems({...spec,wiring:{parts:[parts[0],parts[0]]}},[data])).toThrow(/different ID/);
  });

  it("rejects a seventeenth nesting before any additional work is admitted",()=>{
    let current=data;
    function wrap(i:number) {
      const next=composeSystems({...title,wiring:{parts:[{id:"x",version:current.id}]}},[current]);
      return {...shell,...next,id:key(i+10)};
    }
    for(let i=0;i<16;i++) current=wrap(i);
    expect(current.plan.tasks).toHaveLength(2);
    expect(shape(current.hierarchy)).toEqual({instances:16,depth:16});
    expect(()=>wrap(16)).toThrow(/16 nested/);
  });
});
