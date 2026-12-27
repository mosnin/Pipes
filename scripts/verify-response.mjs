// Independent reference for the finite response analysis. Requires Node,
// Python with NumPy and a local Structures Pro checkout (no external calls).
// STRUCTURES_PRO=../structures-pro node scripts/verify-response.mjs
import {strict as assert} from "node:assert";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {resolve} from "node:path";
import {createJiti} from "jiti";

const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=get("@/domain/studio/assemble");
const {replenishment}=get("@/domain/studio/examples/supply");
const {book,component,stock,read}=get("@/domain/studio/examples/helpers");
const {releaseId}=get("@/domain/studio/release");
const {scan}=get("@/domain/studio/response/linear");
const {runResponse}=get("@/domain/studio/response/run");
const {chooseChannel,defaultResponse}=get("@/domain/studio/response/spec");
const {exportResponse}=get("@/domain/studio/response/record");
const structures=resolve(process.env.STRUCTURES_PRO || "../structures-pro");
const revision="f9c4c305f0c88eae3a4449331f23eb204b286c36";
const git=(...args)=>spawnSync("git",["-C",structures,...args],{encoding:"utf8"}).stdout.trim();
assert.equal(git("rev-parse","HEAD"),revision);
assert.equal(git("status","--porcelain","--","structures"),"");

const seed=390217;
let state=seed;
const draw=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
const array=(n,fun)=>Array.from({length:n},(_,i)=>fun(i));
const matrices=array(2048,i=>{
  const n=1+i%8,m=1+Math.floor(i/8)%16;
  const kind=Math.floor(i/128)%8;
  const scale=10**(16*draw()-8);
  const rows=array(m,j=>array(n,k=>{
    const x=(2*draw()-1)*scale;
    if(!kind)return 0;
    if(kind===1)return j===k?scale:0;
    if(kind===2)return x * 10**(-2*k);
    if(kind===3)return j%2===k%2?x:0;
    return x;
  }));
  if(n>1 && kind===4)for(const row of rows)row[1]=-row[0];
  const r=scan(array(n,k=>array(m,j=>[rows[j][k],rows[j][k]])));
  return {rows,peak:r.peakGain,pattern:r.pattern,rank:r.rank,rms:r.window.map(x=>x.gain)};
});

const a=assemble(replenishment());
const base=defaultResponse(a);
const example=runResponse(a,base);
const file=await exportResponse(a,example);
const networks=array(256,i=>{
  const lag=i===0?1:.8+1.7*draw();
  const gains=array(3,()=>i===0?3:.3+3*draw());
  const settings={};
  const inputs=base.inputs.map(({path},j)=>{
    const site=path.slice(0,path.lastIndexOf("."));
    settings[site+".days"]=lag;
    if(j<3)settings[site+".gain"]=gains[j];
    return chooseChannel(a,path,i===0?10:1+5*draw());
  });
  const outputs=i%3===0?inputs:inputs.map(c=>({...c,scale:1+5*draw()}));
  const mix=i%3===1?Object.fromEntries(inputs.map(c=>[c.path,2*draw()-1])):i%3===2?"least-visible":undefined;
  const r=runResponse(a,{...base,settings,inputs,outputs,mix,at:i===0?2:Math.floor(draw()*200)*.05});
  assert.equal(r.summary.rank,4);
  assert.equal(r.trials.length,30);
  assert.deepEqual(r.summary.advisory,[]);
  return {lag,gains,inputs:inputs.map(x=>x.scale),outputs:outputs.map(x=>x.scale),
    count:r.times.length,envelope:r.envelope,pattern:r.pattern,rms:r.spectrum.map(x=>x.gain),
    plus:r.replays[0].norm,minus:r.replays[1].norm,rank:r.summary.rank,drift:r.summary.drift};
});

// Two physical histories. Their totals coincide at every time. Their
// individual levels require opposite interventions before commitment.
const pair=assemble(book(2,.125,"day",component("pair","Tanks","Two nonnegative levels",
  [stock("a","First",5,"item",true),stock("b","Second",5,"item",true),read("sum","Combined","a + b","item")])));
const levels=defaultResponse(pair);
const observed=runResponse(pair,{...levels,outputs:[chooseChannel(pair,"sum"),chooseChannel(pair,"a")],mix:{a:1,b:-1}});
const aggregate=runResponse(pair,{...levels,outputs:[chooseChannel(pair,"sum")]});
assert.equal(aggregate.summary.rank,1);
assert.equal(observed.summary.rank,2);
const histories=observed.replays.map(row=>row.values.map((xs,j)=>
  xs.map((v,i)=>(observed.originals[j][i]+v).toFixed(5))));
assert.deepEqual(histories[0][0],histories[1][0]);
const names=["drain_first","drain_second"];
const worlds=histories.map(([sum,first],i)=>({id:"history"+i,visible:["sum_"+sum[0]],valid:[names[Number(first[0])>5?0:1]]}));
const adds_observation=Object.fromEntries(histories.map(([,first],i)=>[worlds[i].id,"first_"+first[0]]));
const model={schema:"structures.case.v1",case:"tanks",actor:"Operator",revision:1,
  promise:"Select the overfilled tank before the deadline.",scope:{steps:1,live:false,commit:5},
  actions:names,worlds,changes:[{id:"level",at:4,adds_observation},{id:"late",at:6,adds_observation}]};
const py=spawnSync("python3",["-B",resolve("scripts/response-oracle.py"),structures],{
  input:JSON.stringify({matrices,networks,model}),encoding:"utf8",maxBuffer:64*1024*1024,
  env:{...process.env,OPENBLAS_NUM_THREADS:"1",OMP_NUM_THREADS:"1"}
});
if(py.status!==0)throw new Error(py.stderr || py.error || "Reference failed.");
const reference=JSON.parse(py.stdout);
console.log(JSON.stringify({format:"fabric1.response-study.v1",seed,structures:revision,source:await releaseId(a.book),
  id:file.id,expected:file.expected,simulations:networks.length*30+example.trials.length+aggregate.trials.length+observed.trials.length,
  sample:{peak:example.summary.estimated,time:example.summary.time,last:example.replays[0].last,returned:example.replays[0].settled,
    failedTargets:example.summary.missed},probes:networks.length,matrices:matrices.length,
  fingerprint:createHash("sha256").update(JSON.stringify({networks,matrices,model})).digest("hex"),
  ...reference,limits:"Synthetic finite cases only. Numerical agreement over these samples does not establish stability, identifiability or field performance."},null,2));
