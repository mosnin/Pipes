// LEAN=lean node scripts/verify-cutoffs.mjs
// Exhaust every completion of a prefix and compare it with the advertised
// bounds. The oracle sees all rounds. Fabric1 sees the original run only.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { createJiti } from "jiti";
const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {cutoffStudy,replayCutoff}=get("@/domain/cloud/cutoff-study");
const proof=spawnSync(process.env.LEAN??"lean",["kernels/feedback/Cutoff.lean"],{encoding:"utf8",timeout:60000});
assert.equal(proof.status,0,proof.stderr||proof.stdout||String(proof.error));
assert.equal(proof.stdout.trim(),"");
const checks={completions:0,readings:0,exact:0,unresolved:0,bounds:0,withheld:0,strict:0,weak:0,groups:0};
const checksByOp={
  gte:(s,v)=>s>=v, gt:(s,v)=>s>v, lte:(s,v)=>s<=v, lt:(s,v)=>s<v
};
const deck=Array.from({length:4},(_,i)=>({
  score:i<2?-1:1, correct:i%2===0, costMicros:2+i,attempts:i===3?3:2
}));
const skipped={state:"skipped",costMicros:0,attempts:0};
const cutoffs=[-2,-1,0,1,2];
const seen=(rows,op,cut)=>{
  const index=rows.findIndex(r=>op(r.score,cut));
  const round=index<0?rows.length:index+1;
  const spent=rows.slice(0,round).reduce((a,r)=>a+r.costMicros,0);
  return {round,spent,outcome:index<0?"withheld":rows[index].correct?"right":"wrong"};
};
const sample=(rows,initial)=>{
  const limit=initial.round;
  const feedback=rows.map((step,i)=>i>=limit?skipped:
    {...step,state:i+1<limit?"revise":initial.outcome==="withheld"?"exhausted":"accepted"});
  return {slot:0,project:"A",closed:true,state:initial.outcome==="withheld"?"failed":"completed",pass:initial.outcome==="right",
    costMicros:initial.spent,reserved:0,feedback};
};
for(let rounds=1;rounds<=8;rounds++){
  const ceiling=rounds*5;
  for(const [op,allows] of Object.entries(checksByOp)){
    for(const original of [-1,0,1]){
      const rule={field:"margin",op,value:original,rounds,ceiling};
      const info={cases:1,repetitions:1,trials:1,cutoffs:cutoffs.filter(t=>t!==original)};
      for(let bits=0;bits<4**rounds;bits++){
        const full=Array.from({length:rounds},(_,i)=>deck[(bits>>>(i*2))&3]);
        const initial=seen(full,allows,original), observation=sample(full,initial);
        const study=cutoffStudy(info,rule,[{index:0,observation}]);
        assert.equal(study.state,"descriptive");
        checks.completions++;
        for(const point of study.points){
          const actual=seen(full,allows,point.value);
          const predicted=replayCutoff(rule,point.value,observation.feedback);
          const pass=Number(actual.outcome==="right");
          const unresolved=actual.round>initial.round;
          assert.equal(point.unknown,Number(unresolved));
          assert.ok(point.correct<=pass && pass<=point.possible);
          assert.ok(point.costMicros<=actual.spent && actual.spent<=point.upperMicros);
          assert.equal(point.rounds,Math.min(initial.round,actual.round));
          assert.equal(point.costMicros,predicted.spent);
          checks.bounds+=2;
          checks.readings++;
          if(unresolved){
            checks.unresolved++;
            assert.equal(predicted.outcome,"unknown");
            assert.equal(predicted.spent,initial.spent);
            assert.equal(point.upperMicros,ceiling);
            assert.equal(point.possible,1);
            assert.equal(point.correct,0);
          }else{
            checks.exact++;
            assert.equal(predicted.outcome,actual.outcome);
            assert.equal(predicted.round,actual.round);
            assert.equal(predicted.spent,actual.spent);
            assert.equal(point.upperMicros,actual.spent);
            assert.equal(point.possible,pass);
            assert.equal(point.correct,pass);
            if(actual.outcome==="withheld") checks.withheld++;
          }
          if(op==="gt"||op==="lt") checks.strict++;
          else checks.weak++;
        }
      }
    }
  }
}
// Repeated cases. Each case is correct only when every run releases
// the right answer. Vary independent histories without excluding misses.
let state=314159;
const rand=bound=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%bound;
for(let n=0;n<5000;n++){
  const cases=1+rand(24),repetitions=1+rand(5),trials=cases*repetitions,rounds=1+rand(8);
  const op=Object.keys(checksByOp)[rand(4)],allows=checksByOp[op],original=rand(3)-1;
  const info={cases,repetitions,trials,cutoffs:cutoffs.filter(t=>t!==original)};
  const rule={op,field:"x",rounds,value:original,ceiling:rounds*5};
  const rows=Array.from({length:trials},()=>Array.from({length:rounds},()=>deck[rand(4)]));
  const cells=rows.map((row,slot)=>({index:slot%cases,observation:{
    ...sample(row,seen(row,allows,original)),slot,project:"project-"+slot
  }}));
  const study=cutoffStudy(info,rule,cells);
  assert.equal(study.points.length,5);
  for(const point of study.points){
    const outcomes=rows.map(r=>seen(r,allows,point.value));
    const casesPass=Array(cases).fill(true);
    let cost=0;
    for(const [slot,y] of outcomes.entries()) {
      casesPass[slot%cases]&&=y.outcome==="right";
      cost+=y.spent;
    }
    const correct=casesPass.filter(Boolean).length;
    assert.ok(point.correct<=correct && correct<=point.possible);
    assert.ok(point.costMicros<=cost && cost<=point.upperMicros);
    if(!point.unknown) assert.ok(point.correct===correct && point.possible===correct &&
      point.costMicros===cost && point.upperMicros===cost);
    checks.groups++;
  }
}
console.log(JSON.stringify(checks,null,2));
