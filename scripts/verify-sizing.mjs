// Run python3 -B scripts/verify-sizing.py first and compare its output to
// sizing-reference.json. This program cross-checks the actual application
// solver, its reconstructed configurations and the separate simulation.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createJiti} from "jiti";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {example}=load("@/domain/studio/examples");
const {assemble}=load("@/domain/studio/assemble");
const {sizeSystem,witness,replayPoint}=load("@/domain/studio/sizing/inspect");
const {regionsSizing,regionsCases}=load("@/domain/studio/examples/regions-sizing");
const {sizingStudy}=load("@/domain/studio/sizing/study");
const {study}=load("@/domain/studio/study");
const {capacity}=load("@/domain/studio/capacity");
const {buildCompiler}=load("@/domain/studio/architecture/model");
const read=name=>readFileSync("docs/product/review/"+name);
const hash=data=>createHash("sha256").update(data).digest("hex");
const protocol=read("sizing-protocol.json");
assert.equal(hash(protocol),"a68ccd02685376fd108c0118162e4711f675f54d3e32b0c198d8717846802343");
assert.deepEqual(regionsSizing,JSON.parse(protocol).policy);
assert.deepEqual(regionsCases,JSON.parse(protocol).cases);
const ref=JSON.parse(read("sizing-reference.json"));

function regional(){
  const a=assemble(example("regions"));
  const {tree,summary:s,best}=sizeSystem(a,regionsSizing);
  const compile=buildCompiler(a);
  assert.equal(s.domain,ref.domain);
  assert.equal(s.feasible,ref.feasible);
  assert.equal(s.optimal,ref.minimumCostCount);
  assert.equal(s.best.rank,ref.rank);
  assert.equal(s.frontier.length,ref.frontier.length);
  const b=s.boundaries.find(x=>!x.path);
  const levels=b.limits[0].thresholds;
  assert.equal(b.limits[0].levels,levels.length);
  for(const [cap,count] of Object.entries(ref.atTighterLimits))
    assert.equal(levels.filter(t=>t.value<=Number(cap)).at(-1)?.ways??"0",count);
  const sites=["north","east","south","west"];
  const prior=witness(tree,"14129926622496892199");
  assert.equal(prior.feasible,false);
  assert.equal(prior.cost,58);
  assert.equal(prior.rows[0].values[1],42350);
  assert.deepEqual(prior.rows.filter(r=>!r.local).map(r=>r.path).sort(),["east","south","west"]);
  for(const [i,name] of sites.entries()){
    assert.equal(s.boundaries.find(r=>r.path===name).feasible,ref.local[i]);
    assert.equal(best.rows.find(r=>r.path===name).values[0],ref.rates[i]);
  }
  const sensitivity=[];
  let capacityEngine="";
  for(const [index,row] of s.frontier.entries()){
    const check=replayPoint(tree,row);
    const assignment=tree.space.decode(BigInt(row.rank));
    const actual=capacity(compile(assignment))[0];
    capacityEngine=actual.engine;
    const [reserve,power]=check.rows[0].values;
    assert.deepEqual({reserve,cost:row.cost,power,rank:row.rank},ref.frontier[index]);
    assert.equal(actual.peak,power);
    assert(actual.fits);
    // Compare every frontier representative under screening conditions.
    // Only the pre-selected cheapest representative gets the new cases.
    const cases=index===0?regionsCases:{...regionsCases,validation:[]};
    const result=study(a,sizingStudy(regionsSizing,row.rank,cases));
    assert.equal(result.selected,1);
    assert.equal(result.confirmed,index===0);
    const paired=result.trials.filter(r=>r.candidate===1&&r.phase==="finer");
    assert.equal(paired.length,index===0?6:4);
    assert(paired.every(t=>t.pair.ok));
    assert(result.trials.every(t=>!t.error&&t.complete===(t.candidate===1)&&t.reserves[0].peak===(t.candidate?power:32000)));
    sensitivity.push({reserve,cost:row.cost,power,rank:row.rank,runs:result.trials.length,drift:result.largestDrift,
      worst:Math.max(...paired.slice(0,4).map(r=>r.observations[4]))});
  }
  const proposed=study(a,sizingStudy(regionsSizing,s.best.rank,regionsCases));
  const q=[...ref.queues.design,...ref.queues.validation];
  let compared=0,maxError=0;
  for(const t of proposed.trials){
    const k=t.phase==="validation"?t.scenario+regionsCases.design.length:t.scenario;
    const expected=q[k][t.candidate?"selected":"original"];
    assert.equal(t.observations.length,5);
    [...expected,Math.max(...expected)].forEach((x,i)=>{
      const err=Math.abs(t.observations[i]-x);
      maxError=Math.max(maxError,err);
      compared++;
      assert(err<.003,"case "+k+" discrepancy "+err);
    });
  }
  return {protocol:hash(protocol),reference:hash(read("sizing-reference.json")),domain:s.domain,feasible:s.feasible,
    minimumCostCount:s.optimal,best:s.best,work:s.work,capacityEngine,powerSteps:levels.length,sensitivity,
    originalRejected:!prior.feasible,confirmed:proposed.confirmed,compared,maxError,
    held:proposed.trials.filter(t=>t.phase==="finer"&&t.candidate&&t.scenario>=4).map(t=>t.observations)};
}

// Generate independent, interleaved libraries with both variable and
// fixed loads. Brute force every labelled tuple using a second evaluator.
function generated(trials){
  let seed=837102;
  function pick(n){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(n*seed/0x100000000);
  }
  const roll=xs=>xs[pick(xs.length)];
  const agg=(op,items)=>op==="sum"?items.reduce((t,v)=>t+v,0):op==="min"?Math.min(...items):Math.max(...items);
  let checked=0,feasible=0,frontiers=0,empty=0;
  for(let trial=0;trial<trials;trial++){
    const book=structuredClone(example("regions"));
    // Three regions each have two variable processors. Six fixed units
    // in each group and a fourth fixed region still consume power.
    const slots=[0,8,16,1,9,17].map(i=>book.family.slots[i]);
    book.family.slots=slots;
    const names=["north","east","south"],weights=[1000,1200,1550,2000];
    const tags=["","eco","plus","fast"];
    const costs=[0,pick(5),pick(5),pick(9)];
    const host=book.definitions.find(v=>v.id==="network").reservations[0];
    const area=book.definitions.find(v=>v.id==="region").reservations[0];
    host.mode=roll(["exclusive","concurrent"]);
    area.mode=roll(["exclusive","concurrent"]);
    host.own=pick(1000);area.own=pick(500);
    for(let k=1;k<=3;k++)book.family.variants[k-1].cost=costs[k];
    const local=roll(["sum","max","min"]),root=roll(["sum","max","min"]);
    const values=slots.map(slot=>{
      slot.options=slot.options.slice(0,1+pick(3)).reverse();
      return [0,...slot.options.map(s=>tags.indexOf(s))].map(k=>({k,amount:pick(15)}));
    });
    const minimum=names.map(()=>pick(9));
    const slack=!!pick(2);
    const fee=pick(32),required=pick(6);
    const wat=host.mode==="concurrent"?4:1;
    const wattCap=wat*(area.mode==="concurrent"?8:1)*(1000+pick(850))+host.own+area.own*wat;
    const direction=roll(["min","max"]);
    const policy={fields:[
      {id:"value",unit:"count",combine:local,source:{table:slots.flatMap((s,i)=>values[i].map(x=>({
        option:tags[x.k],value:x.amount,path:s.path
      })))}},
      {id:"power",unit:"W",combine:"sum",source:{reservation:"power"}},
      {id:"price",unit:"cost",combine:"sum",source:{price:true}}
    ],rules:[
      ...names.map((path,i)=>slack?{path,field:"value",max:minimum[i]+10,export:"slack"}:
        {path,field:"value",min:minimum[i],export:"surplus"}),
      {path:"",field:"value",combine:root,min:required},
      {path:"",field:"power",max:wattCap},
      {path:"",field:"price",max:fee}
    ],axis:{field:"value",direction}};
    const {summary:s,tree}=sizeSystem(assemble(book),policy);
    const n=values.reduce((p,x)=>p*x.length,1);
    const options=new Map();
    const thermal=(a,b)=>area.own+(area.mode==="concurrent"?6000+a+b:Math.max(1000,a,b));
    let pass=0,min=Infinity,count=0;
    for(let r=0;r<n;r++){
      const v=[];
      let integer=r,cost=0,changes=0;
      for(let i=values.length-1;i>=0;i--){
        const choice=values[i][integer%values[i].length];
        v[i]=choice;
        integer=Math.floor(integer/values[i].length);
        cost+=costs[choice.k];
        if(choice.k)changes++;
      }
      if(cost>fee)continue;
      const residuals=[],watts=[thermal(1000,1000)];
      for(let i=0;i<3;i++){
        const x=v[i],y=v[i+3];
        const delivered=agg(local,[x.amount,y.amount]);
        residuals.push(slack?minimum[i]+10-delivered:delivered-minimum[i]);
        watts.push(thermal(weights[x.k],weights[y.k]));
      }
      if(Math.min(...residuals)<0)continue;
      const usage=host.own+agg(host.mode==="concurrent"?"sum":"max",watts);
      const amount=agg(root,residuals);
      if(usage>wattCap||amount<required)continue;
      pass++;
      if(cost<min){min=cost;count=0;}
      if(cost===min)count++;
      const old=options.get(amount);
      const preferred=!old||cost<old.cost||cost===old.cost&&changes<old.changes;
      if(preferred)options.set(amount,{value:amount,cost,changes,rank:String(r),power:usage});
    }
    const expected=Array.from(options.values()).filter(x=>!Array.from(options.values()).some(y=>
      y.cost<=x.cost&&(direction==="max"?y.value>x.value:y.value<x.value))).sort((a,b)=>a.cost-b.cost);
    assert.equal(s.domain,String(n));
    assert.equal(s.feasible,String(pass));
    assert.equal(s.optimal,String(count));
    assert.equal(s.frontier.length,expected.length);
    assert.equal(Boolean(s.blocking.length),pass===0);
    expected.forEach((x,i)=>{
      assert.equal(s.frontier[i].rank,x.rank);
      assert.equal(s.frontier[i].cost,x.cost);
      assert.equal(s.frontier[i].value,x.value);
      const r=replayPoint(tree,s.frontier[i]);
      assert.equal(r.changes,x.changes);
      assert.equal(r.rows[0].values[1],x.power);
    });
    checked+=n;feasible+=pass;frontiers+=expected.length;
    if(!pass)empty++;
  }
  return {trials,checked,feasible,frontiers,empty};
}

console.log(JSON.stringify({regions:regional(),generated:generated(1600)},null,2));
