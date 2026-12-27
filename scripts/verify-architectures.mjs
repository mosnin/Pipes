// A plant balance and a direct product of independent probabilities provide
// reference values without calling the graph solver or its ranking methods.
import assert from "node:assert/strict";
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {example}=load("@/domain/studio/examples/index");
const {assemble}=load("@/domain/studio/assemble");
const {evaluate}=load("@/domain/studio/evaluate");
const {analyzeFailure}=load("@/domain/studio/failure/risk");
const {buildCompiler}=load("@/domain/studio/architecture/model");
const {discovery,placementSpace}=load("@/domain/studio/architecture/space");
const {study}=load("@/domain/studio/study");
const original=assemble(example("pumping"));
const configure=buildCompiler(original);
const add=xs=>xs.reduce((x,y)=>x+y,0);
const hash=data=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
function reserve(demand,rate) {
  // One-hour emptying time. Once a tank drops below a single hour's
  // deficit the outlet is volume-limited and volume decays exponentially.
  const d=Math.max(0,demand-rate);
  if(!d) return 350;
  const t=350/d-1;
  return t>=20?350-20*d:d*Math.exp(t-20);
}
function expected(layout,load) {
  const rates=[44,76,70,84],trips=[.04,.025,.04**2,.04**3];
  const power=add(layout.map(i=>[3,4,4,6][i]));
  const cost=add(layout.map(i=>[0,3,5,7][i]));
  const instances=7+add(layout.map(i=>[0,0,2,3][i]));
  const risk=1-layout.map(i=>1-trips[i]).reduce((x,y)=>x*y,.997);
  const tanks=layout.map((j,k)=>reserve(load*[.82,1,1.24][k],rates[j]));
  const minimum=Math.min(...tanks);
  return {power,instances,cost,risk,tanks,minimum,pass:minimum>=150 && risk<=.035 && power<=13};
}
let comparisons=0,maxRiskError=0,volumes=0;
const maxError=[0,0], cases=[], layouts=[];
for(let i=0;i<64;i++){
  const layout=[Math.floor(i/16),Math.floor(i/4)%4,i%4];
  layouts.push(layout);
  const configured=configure(layout);
  const measured=analyzeFailure(configured,"",{limit:1});
  for(const peak of [50,61,63,71]){
    const ref=expected(layout,peak);
    assert.equal(configured.scopes.size,ref.instances);
    maxRiskError=Math.max(maxRiskError,Math.abs(measured.risk-ref.risk));
    assert(maxRiskError<1e-13);
    for(let half=0;half<=1;half++){
      const report=evaluate(configured,{peak},!!half);
      assert.equal(report.demands[0].peak,ref.power);
      const passed=report.readings.every(r=>r.pass) && report.demands[0].fits && measured.risk<=.035;
      assert.equal(passed,ref.pass);
      for(const [k,r] of report.readings.entries()){
        const error=Math.abs(r.value-(k===3?ref.minimum:ref.tanks[k]));
        maxError[half]=Math.max(maxError[half],error);
        assert(error<.25,"Tank error exceeds 250 L at "+layout+"/"+peak);
        volumes++;
      }
      comparisons++;
    }
    cases.push({layout,peak,ref});
  }
}
const reviews=[];
for(const budget of [13,15,16]){
  const all=layouts.map(layout=>({layout,...expected(layout,61)})).filter(x=>x.cost<=budget);
  assert(all.length<=60);
  const valid=all.filter(x=>x.pass);
  for(const priority of ["cost","risk","performance"]){
    const a=await study(original,{synthesis:{priority,budget,seed:33731,trials:60},objective:{reading:3,direction:"max"},
      design:[{peak:61}],validation:[{peak:63}]});
    assert.equal(a.search.evaluated,all.length);
    assert.deepEqual(a.candidates.map(c=>c.architecture.choices),all.map(x=>x.layout));
    const best=valid.slice().sort((x,y)=>{
      const d=priority==="cost"?x.cost-y.cost:priority==="risk"?x.risk-y.risk:y.minimum-x.minimum;
      return Math.abs(d)>1e-11?d:x.cost-y.cost||Math.round((x.risk-y.risk)*1e12)||y.minimum-x.minimum;
    })[0];
    assert.deepEqual(a.candidates[a.selected].architecture.choices,best.layout);
    assert.equal(a.confirmed,expected(best.layout,63).pass);
    const unique=new Set();
    const edge=valid.filter(p=>{
      if(valid.some(q=>q.cost<=p.cost && q.risk<=p.risk+1e-12 && q.minimum>=p.minimum &&
        (q.cost<p.cost || q.risk<p.risk-1e-12 || q.minimum>p.minimum)))return false;
      const key=[p.cost,p.risk.toFixed(12),p.minimum].join();
      if(unique.has(key))return false;
      unique.add(key);return true;
    }).map(p=>all.indexOf(p));
    assert.deepEqual(a.search.frontier.slice().sort((x,y)=>x-y),edge);
    reviews.push({budget,priority,affordable:all.length,passing:valid.length,frontier:edge,selected:a.selected,confirmed:a.confirmed});
  }
}
function library(length) {
  const variants=Array.from({length:4},(_,j)=>({id:"item"+j,cost:j+1}));
  return {variants,slots:Array.from({length},(_,j)=>({path:"p"+j,options:variants.slice(0,1+j%4).map(x=>x.id)}))};
}
let counts=0,placements=0;
for(let n=1;n<10;n++) for(let b=0;b<10;b++){
  const lib=library(n), space=placementSpace(lib,b);
  let index=0n;
  function visit(layout,cost=0) {
    if(layout.length===n){
      const match=space.describe(layout);
      assert.equal(match.cost,cost);
      assert.equal(match.rank,String(index));
      assert.deepEqual(space.decode(index),layout);
      index++;placements++;return;
    }
    for(let j=0;j<=lib.slots[layout.length].options.length && cost+j<=b;j++)visit(layout.concat(j),cost+j);
  }
  visit([]);
  assert.equal(space.affordable,index);
  counts++;
}
// The stress test measures the search index with a synthetic objective.
// It makes no throughput claim about running quadrillions of simulations.
const stress=library(32);
const search=discovery(stress,{trials:60,seed:15,budget:27,priority:"cost"});
const samples=[],methods={};
for(let i=0;i<search.count;i++){
  const s=search.propose();
  assert(s.cost<=27);
  assert(s.parents.every(parent=>parent<i));
  search.observe(i,[s.cost-2*s.changes]);
  samples.push(s);
  methods[s.method]=(methods[s.method]??0)+1;
}
assert.equal(new Set(samples.map(s=>s.rank)).size,60);
console.log(JSON.stringify({plant:{layouts:64,comparisons,volumes,maxRiskError,maxVolumeError:maxError,referenceDigest:hash(cases)},
  reviews,index:{counts,placements,stress:{...search.summary(),methods,digest:hash(samples)}}},null,2));
