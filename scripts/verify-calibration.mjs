// Independent validation against the closed form of a constant-power rack.
// No fitted coefficients, simulated time series or residuals are used to
// generate the observations. A separate power balance checks the integrator.
import assert from "node:assert/strict";
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {coolingBench}=load("@/domain/studio/calibration/bench");
const {cooling}=load("@/domain/studio/examples/cooling");
const {assemble}=load("@/domain/studio/assemble");
const {study}=load("@/domain/studio/study");
const {evaluate}=load("@/domain/studio/evaluate");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const rack=assemble(cooling());
const exact=({load,speed},C,G,time)=>{
  const outlet=293.15+load/(G*speed)*-Math.expm1(-G*speed*time/C);
  return [outlet, (outlet-293.15)*G*speed];
};
const bench=coolingBench();
const conditions=[...bench.design,...bench.validation];
let runs=0,points=0;
const results=[];
const errors=[{temperature:0,heat:0,balance:0},{temperature:0,heat:0,balance:0}];
const time=[.05,.15,.3,.4,.65,.95,1.35,1.7,2];
for(const capacity of [.6,.8,1]) for (const transfer of [1.6,2,2.4]) {
  for(const [k,max] of errors.entries()) for(const settings of conditions) {
    const controls={...settings,"rack.body.capacity":capacity,"loop.transfer":transfer};
    const {run}=evaluate(rack,controls,!!k);
    runs++;
    assert.equal(run.times.length,k?81:41);
    for(const [i,t] of run.times.entries()) {
      const [T,Q]=exact(settings,capacity,transfer,t);
      const actual=run.series.outlet[i],removed=run.series["loop.removed"][i];
      max.temperature=Math.max(max.temperature,Math.abs(actual-T));
      max.heat=Math.max(max.heat,Math.abs(removed-Q));
      max.balance=Math.max(max.balance,Math.abs((actual-293.15)*capacity-run.series["rack.body.stored"][i]));
      points++;
    }
  }
  for(const scale of [0,.05,.12,.21]) {
    const config=coolingBench();
    config.calibration.traces=conditions.map((c,k)=>time.map((t,i)=>{
      const [T,Q]=exact(c,capacity,transfer,t);
      const noise=Math.sin(i*5+1+k*19)*scale;
      return [t,T+noise,Q-1.95*noise];
    }));
    const one=study(rack,config),pick=one.candidates[one.selected].settings;
    assert.equal(pick["rack.body.capacity"]??.6,capacity);
    assert.equal(pick["loop.transfer"]??1.6,transfer);
    assert.deepEqual(one.fit.admissible,[one.selected]);
    assert.ok(one.fit.folds.every(x=>x.selected===one.selected&&x.transferred));
    assert.equal(one.confirmed,!!one.selected);
    const alt=structuredClone(config);
    for(const row of alt.calibration.traces.at(-1))row[2]+=3.5;
    const two=study(rack,alt);
    assert.equal(two.selected,one.selected);
    assert.deepEqual(two.fit,one.fit);
    assert.equal(two.confirmed,false);
    assert.equal(two.safe,false);
    assert.ok(two.trials.at(-1).fit.missed>=time.length);
    for(const s of [one,two]){
      assert.ok(s.trials.every(t=>t.phase==="design"||(t.phase==="finer"&&t.scenario<3)||!t.candidate||t.candidate===s.selected));
      runs+=s.trials.length;
    }
    results.push([capacity,transfer,scale,one.selected,one.confirmed,two.confirmed,one.fit.rows[one.selected].rmse]);
  }
}
for(const key of ["temperature","heat"]) {
  assert.ok(errors[0][key]<.001);
  assert.ok(errors[1][key]<errors[0][key]/12);
}
assert.ok(errors.every(m=>m.balance<1e-10));
const fitted=study(rack,bench);
const {compareSignals}=load("@/domain/studio/calibration/profile");
const signals=compareSignals(fitted.spec,fitted.trials.at(-1)).map(({path,rmse,mae,peak,bias})=>({path,rmse,mae,peak,bias}));
const report={
  source:"synthetic",parameters:9,conditions:4,analyticSamples:points,maximumAbsoluteErrors:errors,
  recoveries:results.length,baselineRetained:results.filter(x=>!x[3]).length,
  confirmedChanges:results.filter(x=>x[4]).length,shiftedHoldoutsRejected:results.length,
  rankingChangesFromHoldout:0,verificationRuns:runs,summaryDigest:hash(results),
  demo:{trials:fitted.trials.length,selected:fitted.selected,confirmed:fitted.confirmed,signals}
};
console.log(JSON.stringify(report,null,2));
