import {describe,expect,it} from "vitest";
import {inspectLineage} from "@/domain/cloud/lineage/agent";
import {layout,selectedPath} from "@/components/cloud/lineage/layout";
import {dependencies,pathAt,scope,trace} from "@/domain/cloud/lineage/trace";
import {reference} from "@/domain/cloud/lineage/reference";
import type {WorkGraph,WorkLink} from "@/domain/cloud/topology";
import type {Overview} from "@/domain/cloud/overview";

function model(n:number,edges:[number,number][]):WorkGraph{
  const key=(i:number)=>"system:"+String(i).padStart(4,"0");
  return {
    nodes:Array.from({length:n},(_,i)=>({key:key(i),kind:"system",ref:String(i),href:"/hidden",title:"secret"})),
    links:edges.map(([a,b])=>({from:key(b),to:key(a),relation:"uses"}))
  };
}
const g=model(9,[[0,1],[0,2],[1,3],[2,3],[3,4],[3,5],[5,6],[6,4],[4,3],[7,3],[4,8]]);
const focus=g.nodes[0].key;
const data={window:80,workspace:{id:"w"},versions:[],projects:[],reports:[],runs:[],loops:[],benchmarks:[],workflows:[]} as unknown as Overview;
describe("Workspace lineage",()=>{
  it("checks longer alternatives, cycles, unreachable predecessors and joint losses",()=>{
    const t=trace(g,focus,"impact");
    expect(t.summary).toMatchObject({linked:7,via:3,hidden:0,depth:4});
    expect(pathAt(t,8).map(x=>x.id)).toEqual([0,1,3,4,8]);
    expect(pathAt(t,8,2n).map(x=>x.id)).toEqual([0,2,3,4,8]);
    expect(()=>pathAt(t,8,3n)).toThrow();
    expect(pathAt(t,8).filter(x=>x.required).map(x=>x.id)).toEqual([0,3,4,8]);
    expect(dependencies(t,3)).toEqual([4,5,6,8]);
    expect(t.after.lost[1]).toBe(0);
    const one=trace(g,focus,"impact",[g.nodes[1].key]);
    expect(one.summary).toMatchObject({hidden:1,lost:0,fewer:5});
    expect(one.after.lost[2]).toBe(5);
    const both=trace(g,focus,"impact",[g.nodes[1].key,g.nodes[2].key]);
    expect(both.summary).toMatchObject({hidden:2,lost:5,remaining:0});
    expect(pathAt(both,8,1n,true).map(x=>x.id)).toEqual([0,1,3,4,8]);
    expect(()=>pathAt(both,8)).toThrow();
    const reversed=trace(g,g.nodes[8].key,"origins");
    expect(pathAt(reversed,0)[1].links).toEqual([{relation:"uses",reversed:false}]);
  });
  it("labels a shortest-path-only bottleneck and counts object routes once across verbs",()=>{
    const graph=model(6,[[0,1],[1,4],[0,2],[2,3],[3,4],[4,5],[1,4],[4,4]]);
    graph.links.push({...graph.links[1],relation:"derived from"});
    const t=trace(graph,focus,"impact");
    expect(t.after.count[4]).toBe(1n);
    expect(pathAt(t,5)[1].required).toBe(false);
    expect(pathAt(t,5)[2].links).toEqual([{relation:"derived from",reversed:true},{relation:"uses",reversed:true}]);
    const longer=trace(graph,focus,"impact",[graph.nodes[1].key]);
    expect(longer.summary).toMatchObject({longer:2,lost:0});
    expect(pathAt(longer,5).map(x=>x.id)).toEqual([0,2,3,4,5]);
  });
  it("keeps every recorded relation oriented and excludes out-of-window references",()=>{
    const verbs: WorkLink["relation"][]=["uses","derived from","launches","evaluates","executes","pursues",
      "child of","compares","tests","selects","reviews"];
    for(const relation of verbs) {
      const graph=model(2,[[0,1],[0,2]]);
      graph.links[0].relation=relation;
      const flip=!["launches","tests","selects"].includes(relation);
      const t=trace(graph,graph.nodes[flip?0:1].key,"impact");
      expect(t.summary.linked).toBe(1);
      expect(pathAt(t,flip?1:0)[1].links).toEqual([{relation,reversed:flip}]);
    }
  });
  it("ranks paths above safe integer precision and avoids path enumeration",()=>{
    const edges:[number,number][]=[];
    let i=0;
    for(;i<1800;i+=3)edges.push([i,i+1],[i,i+2],[i+1,i+3],[i+2,i+3]);
    const t=trace(model(i+1,edges),focus,"impact");
    const count=1n<<600n;
    expect(t.after.count[i]).toEqual(count);
    const last=pathAt(t,i,count);
    expect(last.map(p=>p.id).slice(0,5)).toEqual([0,2,3,5,6]);
    expect(last.filter(p=>p.required)).toHaveLength(601);
    expect(t.after.lost[3]).toBe(1797);
  });
  it("binds numbered pages to the current authorized scope without names or payloads",async()=>{
    const call=(v:object)=>inspectLineage(data,g,focus,v,2);
    const t=await call({});
    const {expected}=t;
    expect(JSON.stringify(t)).not.toMatch(/secret|hidden\.example|\/hidden|workspace/);
    expect(JSON.stringify(t).length).toBeLessThan(480);
    expect(await call({expected,show:"list",filter:"via"})).toMatchObject({total:3,next:2,items:[{n:4,loss:4},{n:5,loss:1}]});
    expect(await call({expected,show:"path",target:9,rank:"2",offset:1})).toMatchObject({total:5,next:3,
      items:[{n:3,required:false,links:["<uses"]},{n:4,required:true}]});
    expect(await call({expected,show:"losses",target:4})).toMatchObject({total:4,items:[{n:5},{n:6}]});
    expect(await call({expected,omit:[2,3]})).toMatchObject({lost:5,hidden:2});
    await expect(call({expected,omit:[2,3],show:"path",target:9})).rejects.toThrow(/original/);
    expect(await call({expected,omit:[2,3],show:"path",target:9,original:true})).toMatchObject({paths:"2"});
    const swapped={nodes:g.nodes.slice().reverse(),links:g.links.slice().reverse()};
    expect((await inspectLineage(data,swapped,focus,{})).expected).toEqual(expected);
    const altered=structuredClone(g);
    altered.nodes[3].state="retired";
    await expect(inspectLineage(data,altered,focus,{expected})).rejects.toThrow(/changed/);
    expect(await reference(trace(g,focus,"impact"),"other",scope(data))).not.toBe(expected);
    for(const q of [{expected,omit:[1]},{expected,omit:[2,g.nodes[1].key]},{expected,omit:[8]},
      {expected,direction:"origins"},{expected,show:"list",offset:10},{show:"list"},{omit:[2]},
      {expected,target:9,show:"path",rank:"0"},{target:2},{expected,show:"losses",target:8},
      {expected,admetos:true},{expected,original:true}])
      await expect(call(q)).rejects.toThrow();
  });
});

it("keeps a distant selection visible in a bounded diagram and reports all routes in the inspector",()=>{
  const records=model(100,[
    ...Array.from({length:15},(_,i):[number,number]=>[i,i+1]),
    ...Array.from({length:84},(_,i):[number,number]=>[9,16+i]),
  ]);
  const t=trace(records,focus,"impact");
  const selected=selectedPath(t,99,false,1n);
  const d=layout(t,selected);
  expect(t.rows).toHaveLength(99);
  expect(selected.path).toHaveLength(11);
  expect(d.cols).toHaveLength(6);
  expect(d.skip).toEqual(7);
  expect(d.slots.has(99)).toBe(true);
  expect(d.slots.size).toBeLessThanOrEqual(24);
  expect(d.slots.has(0)).toBe(false);
  expect(d.bars.filter(e=>e.active).map(e=>e.b)).toEqual([8,9,99]);
  const lost=trace(records,focus,"impact",[records.nodes[8].key]);
  const prior=selectedPath(lost,99,false,5n);
  expect(prior).toMatchObject({before:true,chosen:1n});
  expect(layout(lost,prior).bars.filter(b=>b.active).every(b=>b.lost)).toBe(true);
  expect(layout(t,selectedPath(t,0,false,1n)).slots.has(0)).toBe(true);
});
