// Check two different formulations without reusing the solver's graph search.
// (1) Exhaustive cuts with cycles, self loops, parallel and reverse arcs.
// (2) All integral colorings on small acyclic ledgers, including unused marks.
// Run with node scripts/verify-origins.mjs from the project root.
import {createJiti} from "jiti";
import assert from "node:assert/strict";
import {resolve} from "node:path";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {maximize,verify}=load("@/domain/studio/origins/flow");
const {assemble}=load("@/domain/studio/assemble");
const {example}=load("@/domain/studio/examples");
const {inspectBalance}=load("@/domain/studio/boundary/agent");
const stats={seed:720129,cyclic:{ledgers:2500,objectives:0,cuts:0,peakScans:0},
  direct:{ledgers:12000,allocations:0,ambiguous:0,peakAllocations:0,distinctScores:0},cases:[]};
let state=stats.seed;
function random(n){
  state=(Math.imul(1664525,state)+1013904223)>>>0;
  return state%n;
}
function trial(nodes,arcs,marks,chosen){
  const mark=Uint8Array.from(marks);
  const meter={remaining:10_000_000};
  const supply=arcs.reduce((s,x,i)=>s+(mark[i]?x.cap:0n),0n);
  const targets=[Uint8Array.from(chosen),Uint8Array.from(arcs,(x,i)=>Number(x.v===1&&!chosen[i]))];
  const bounds=targets.map(objective=>{
    const result=maximize(nodes,arcs,mark,objective,meter);
    assert(verify(nodes,arcs,mark,objective,result));
    return result;
  });
  return {targets,bounds,low:Number(supply-bounds[1].value),high:Number(bounds[0].value),scans:10_000_000-meter.remaining};
}
for(let t=0;t<stats.cyclic.ledgers;t++){
  const nodes=random(7)+3,vertex=()=>2+random(nodes-2),arcs=[],marks=[],chosen=[];
  function add(u,v,x){
    arcs.push({u,v,cap:BigInt(x)});
    marks.push(u===0&&random(5)!==1?1:0);
    chosen.push(v===1&&random(5)!==2?1:0);
  }
  // Each walk adds either complete source-to-sink flow or a circulation.
  for(let k=0;k<3+t%9;k++){
    const turns=random(7),x=random(121)+1;
    let v=vertex();
    const initial=v;
    if(k!==1)add(0,v,x);
    for(let i=0;i<turns;i++){
      const next=vertex();
      add(v,next,x);
      v=next;
    }
    add(v,k===1?initial:1,x);
  }
  const {targets,bounds,scans}=trial(nodes,arcs,marks,chosen);
  stats.cyclic.peakScans=Math.max(stats.cyclic.peakScans,scans);
  for(const [k,objective] of targets.entries()){
    let value=Infinity;
    // Bit zero includes the source. Bit one excludes the sink.
    for(let mask=1;mask<(1<<nodes);mask+=4){
      let cap=0;
      for(let i=0;i<arcs.length;i++){
        const {u,v,cap:volume}=arcs[i];
        if((u===0&&!marks[i])||(v===1&&!objective[i]))continue;
        if(((1<<u)&mask)&&!((1<<v)&mask))cap+=Number(volume);
      }
      value=Math.min(value,cap);
      stats.cyclic.cuts++;
    }
    assert.equal(value,Number(bounds[k].value),"exhaustive cut "+t);
    stats.cyclic.objectives++;
  }
}

// Assign individual crossing quantities at each store, forwarding the
// marked part to later stores. There is no optimization, residual graph,
// cut or capacity relaxation in this enumeration.
function enumerate(nodes,arcs,marks,chosen){
  const held=Array(nodes).fill(0),out=held.map(()=>[]),scores=new Set();
  for(const [i,{u,v,cap}] of arcs.entries()){
    if(u===0)held[v]+=marks[i]*Number(cap);
    else out[u].push({dest:v,limit:Number(cap),selected:chosen[i]});
  }
  let count=0;
  function assign(node,i,left,score){
    if(node===nodes){
      count++;
      scores.add(score);
      return;
    }
    const exits=out[node];
    if(i===exits.length){
      if(!left)assign(node+1,0,held[node+1],score);
      return;
    }
    const {dest,limit,selected}=exits[i];
    for(let x=0;x<=Math.min(left,limit);x++){
      held[dest]+=x;
      assign(node,i+1,left-x,score+selected*x);
      held[dest]-=x;
    }
  }
  assign(2,0,held[2],0);
  assert(count>0);
  return {count,scores};
}
for(let t=0;t<stats.direct.ledgers;t++){
  const nodes=4+random(3),arcs=[],marks=[],chosen=[];
  const held=Array(nodes).fill(0);
  function add(u,v,n){
    arcs.push({u,v,cap:BigInt(n)});
    marks.push(Number(u===0&&random(7)<4));
    chosen.push(Number(v===1&&random(7)<3));
    held[v]+=n;
  }
  for(let u=2;u<nodes;u++){
    add(0,u,random(2)+1);
    if(u===2||random(5)<2)add(0,u,1);
    let left=held[u];
    while(left>0){
      const v=(u+1===nodes||random(7)<3)?1:u+1+random(nodes-u-1);
      const x=t%4?Math.min(random(3)+1,left):1;
      add(u,v,x);
      left-=x;
    }
  }
  const {low,high}=trial(nodes,arcs,marks,chosen);
  const {count,scores}=enumerate(nodes,arcs,marks,chosen);
  assert.equal(low,Math.min(...scores),"lowest complete assignment "+t);
  assert.equal(high,Math.max(...scores),"highest complete assignment "+t);
  stats.direct.allocations+=count;
  stats.direct.ambiguous+=Number(high!==low);
  stats.direct.distinctScores+=scores.size;
  stats.direct.peakAllocations=Math.max(stats.direct.peakAllocations,count);
}
for(const model of ["water","grid","motors","company"]){
  const a=assemble(example(model));
  for(const gate of model==="water"?[{},...Array.from({length:4},(_,i)=>({
    from:{keys:["direct/rain"],first:240*i,last:240*(i+1)},to:{keys:["direct/supply"],last:480}
  }))]:[{}]){
    const r=await inspectBalance(a,{balance:{origin:gate}});
    assert(r.verified);
    assert(r.aggregate[0]<=r.minimum&&r.minimum<=r.maximum&&r.maximum<=r.aggregate[1]);
    if(r.to.last<=r.from.first)assert.equal(r.maximum,0);
    stats.cases.push({model,...r});
  }
}
console.log(JSON.stringify(stats,null,2));
