// Offline, deterministic cross-checks. Run from the repository root with
// node scripts/verify-sweep.mjs --compare > sweep-check.json. No external services.
// --compare checks every worker receipt against an independent, single-group run.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createJiti} from "jiti";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {example}=load("@/domain/studio/examples");
const {assemble}=load("@/domain/studio/assemble");
const {study}=load("@/domain/studio/study");
const {price,screeningOnly,intervals,economy,targets}=load("@/domain/studio/sweep/plan");
const {combine,screen,openScreening,checkReplay,finalRequest,envelope}=load("@/domain/studio/sweep/reduce");
const {reviewRank,readings}=load("@/domain/studio/sweep/review");
const {craneSweep}=load("@/domain/studio/examples/crane-sweep");
const {regionsSweep}=load("@/domain/studio/examples/regions");
const hash=value=>createHash("sha256").update(value).digest("hex");
const sum=values=>values.reduce((n,x)=>n+x,0);
const protocol=(name,digest)=>{
  const bytes=readFileSync("docs/product/review/"+name+"-protocol.json");
  assert.equal(hash(bytes),digest);
  return JSON.parse(bytes);
};

const small=protocol("sweep","556d72fbebe6fb67f8b2f750850eebc141754a3a923213916455654cded16f31");
const large=protocol("regions","3541a4b213034d988ae542a94104b194d17f549a13cf7b7326d27a19c17a553d");
assert.deepEqual(small.request,craneSweep);
assert.deepEqual(large.request,regionsSweep);

// Independent O(n²) check of the reported frontier. Earlier numeric ranks
// win perfect ties. Every dominated entry has a witness on the frontier.
function pareto(rows){
  const kept=rows.filter(x=>x.passed).map(x=>({rank:x.rank,key:[x.cost,...x.order.slice(8)]}));
  function dominates(a,b){
    const u=a.key,v=b.key;
    if(u[0]>v[0]||u[1]>v[1]||u[2]>v[2])return false;
    return u[0]<v[0]||u[1]<v[1]||u[2]<v[2]||u[3]<v[3]||
      (u[3]===v[3]&&BigInt(a.rank)<BigInt(b.rank));
  }
  const frontier=kept.filter(v=>!kept.some(u=>dominates(u,v)));
  for(const row of kept)assert(frontier.includes(row)||frontier.some(u=>dominates(u,row)));
  return frontier.sort((x,y)=>x.key[0]-y.key[0]||x.key[1]-y.key[1]||x.key[2]-y.key[2]).map(x=>x.rank);
}

function properties(){
  let seed=913,points=0,alternatives=0;
  function sample(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
  for(let k=0;k<4000;k++){
    const rows=Array.from({length:sample(60)+1},(_,i)=>{
      const changes=sample(4);
      return {rank:String(i),cost:sample(9),changes,passed:!!sample(3),
        order:[0,0,0,0,0,0,0,0,sample(7),sample(7)-3,changes]};
    });
    const actual=envelope(rows);
    assert.deepEqual(actual,pareto(rows));
    assert.deepEqual(envelope(rows.reverse()),actual);
    points+=rows.length;
    const count=BigInt(sample(90)+1),span=k%7===0?count:count+(1n<<BigInt(sample(175)))+BigInt(sample(1024));
    const ranks=targets(span+1n,Number(count)+1,sample(0xffffffff)).map(BigInt);
    for(const [i,r] of ranks.entries()){
      const n=BigInt(i);
      assert(r>n*span/count&&r<=(n+1n)*span/count&&r<=span);
    }
    alternatives+=ranks.length;
  }
  return {frontiers:4000,points,partitions:4000,alternatives};
}

async function trial(a,request){
  const p=await price(a,request),pieces=[];
  const safe=screeningOnly(p);
  assert.deepEqual(safe.request.study.validation,[]);
  const next=await openScreening(a.book,safe);
  for(let part=p.quote.parts-1;part>=0;part--){
    const piece=await next(part);
    if(process.argv.includes("--compare"))assert.deepEqual(piece,await screen(a,safe,part));
    pieces.push(piece);
  }
  const r=await combine(a,p,pieces);
  assert.deepEqual(r,await combine(a,p,pieces.slice().reverse()));
  assert.deepEqual(r.frontier,pareto(r.rows));
  assert.deepEqual(r.rows.map(x=>x.rank),["0",...intervals(p)]);
  assert.equal(r.rows[0].rank,"0");
  const spec=await finalRequest(a,p,r);
  const s=study(a,spec);
  await checkReplay(s,r);
  return {p,r,s,summary:{plan:p.quote.id,decision:r.id,designs:p.quote.designs,groups:p.quote.parts,runs:p.quote.runs,
    passing:r.passing,invalid:r.invalid,unstable:r.rows.filter(v=>v.disagreements).length,
    frontier:r.frontier,shortlist:r.shortlist,winner:r.best.rank,cost:r.best.cost,confirmed:s.confirmed}};
}

async function crane(){
  const a=assemble(example(small.source));
  const {p,r,s,summary}=await trial(a,small.request);
  assert.equal(r.best.rank,"94");
  assert.deepEqual(r.frontier,["94","145"]);
  assert.equal(s.confirmed,true);
  const repeats=[];
  for(const partSize of [2,8,29,economy(a,p).partSize]){
    const q=await trial(a,{...small.request,partSize});
    for(const k of ["rows","best","passing","frontier","shortlist"])assert.deepEqual(q.r[k],r[k]);
    assert.deepEqual(q.s,s);
    repeats.push({partSize,groups:q.p.quote.parts,runs:q.p.quote.runs});
  }
  const misses=p.request.study.design.map(()=>a.goals.map(()=>0));
  for(const row of r.rows){
    const verified=await reviewRank(a,p,row);
    misses.forEach((list,i)=>readings(a,verified,i).cells.forEach((c,j)=>{if(c.failed)list[j]++;}));
  }
  return {...summary,repeats,measurements:a.goals.map(g=>g.name),misses};
}

// The benchmark is intentionally simple enough for an independent solution.
// When spare capacity c is positive the queue first falls at rate c, then
// decays exponentially. Otherwise the entire horizon is capacity-limited.
function backlog(capacity,arrival){
  const c=capacity-arrival;
  const linear=c<=0?6:Math.min(6,Math.max(0,12/c-1));
  return (12-linear*c)*Math.exp(linear-6);
}

function actual(rank,{load,shift}){
  const digits=BigInt(rank).toString(4).padStart(32,"0").split("").map(Number);
  const demand=[load,load*(1+shift),load,load*(1-shift)];
  const capacity=demand.map((_,i)=>sum(digits.slice(8*i,8*i+8).map(n=>10+2*n)));
  const queues=capacity.map((c,i)=>backlog(c,demand[i]));
  const cost=sum(digits.map(n=>[0,1,3,6][n])),watts=sum(digits.map(n=>[1000,1200,1550,2000][n]));
  const worst=Math.max(...queues);
  return {capacity,cost,watts,queues,worst,passed:watts<=50000&&worst<=2};
}

async function regions(){
  const a=assemble(example(large.source));
  const {p,r,s,summary}=await trial(a,large.request);
  assert.equal(p.quote.total,String(4n**32n));
  assert.equal(p.quote.complete,false);
  let maximumError=0,disagree=0;
  for(const point of r.rows){
    const rows=p.request.study.design.map(d=>actual(point.rank,d));
    assert.equal(rows[0].cost,point.cost);
    if(rows.every(v=>v.passed)!==point.passed)disagree++;
    maximumError=Math.max(maximumError,Math.abs(point.value-Math.max(...rows.map(v=>v.worst))));
  }
  assert.equal(disagree,0);
  assert(maximumError<.01,"Check integration discrepancy against the exact queue solution");
  const expected=actual(r.best.rank,p.request.study.validation[0]);
  assert.equal(s.confirmed,false);
  assert.equal(expected.passed,false);
  for(const row of s.trials.filter(t=>t.candidate===s.selected&&(t.phase==="validation"||t.scenario>=s.spec.design.length))){
    expected.queues.forEach((v,i)=>assert(Math.abs(v-row.observations[i])<.01));
  }
  return {...summary,possible:p.quote.total,checked:r.rows.length,disagree,maximumError,expected};
}
console.log(JSON.stringify({properties:properties(),crane:await crane(),regions:await regions()},null,2));
