// Run from the repository root with Node 24. No credentials or service needed.
// Each control is tested from the installed graph on both sides of the
// nominal value. Integer reservations are held apart from this comparison.
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { resolve } from "node:path";
const load = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { EXAMPLES, example } = load("@/domain/studio/examples");
const { assemble } = load("@/domain/studio/assemble");
const { evaluate } = load("@/domain/studio/evaluate");
const {adjoint}=load("@/domain/studio/adjoint/reverse");

const {measure,designTrials}=load("@/domain/studio/evaluate");
const {goalFor,rank,timeline}=load("@/domain/studio/adjoint/selection");
const {simulate}=load("@/domain/dynamics/simulate");
const {review}=load("@/domain/studio/adjoint/review");
const {limits}=load("@/domain/studio/adjoint/tape");
const {book,component,constant,flow,carry,stock,read,outside,wire}=load("@/domain/studio/examples/helpers");

function close(x,y,d=1e-9){
  assert(Number.isFinite(x)&&Math.abs(x-y)<=d*Math.max(1,Math.abs(x),Math.abs(y)),x+" does not match "+y);
}

// An independent generating polynomial for a closed feedback loop. No
// solver state, recorded stages or perturbations enter this calculation.
function analytic(){
  const checks=[];
  for(const method of ["euler","rk4"])for(const dt of [.2,.1,.05])for(const loss of [.125,.5,1.25,3,5.1]){
    const a=assemble({...book(4,dt,"s",component("tank","Tank","Constant fractional loss.",[
      stock("mass","Mass","quantity","kg"),constant("quantity","Opening",11,"kg"),
      constant("rate","Rate",loss,"1/s"),flow("out","Drain","rate * mass","kg/s"),outside(),
      read("sensor","Reading","mass","kg")],[...carry("mass","out","outside"),wire("mass","out"),wire("mass","sensor")])),method});
    const base=evaluate(a),n=4/dt;
    const goal=goalFor(a,base,{target:{path:"sensor",reading:"end"}});
    const g=adjoint(a,base.run,goal);
    const z=-loss*dt;
    const p=method==="euler"?1+z:1+z+z**2/2+z**3/6+z**4/24;
    const dp=method==="euler"?1:1+z+z**2/2+z**3/6;
    const expected=[11*p**n,p**n,-44*dp*p**(n-1)];
    const actual=[g.reading.value,g.derivatives.find(x=>x.path==="quantity").slope,g.derivatives.find(x=>x.path==="rate").slope];
    for(const [i,x] of actual.entries()){
      close(x,expected[i],1e-11);
      checks.push(Math.abs(x-expected[i]));
    }
  }
  return {runs:checks.length/3,comparisons:checks.length,maxAbsoluteGap:Math.max(...checks)};
}

// Test every continuous setting independently, including zero-effect
// directions. The finite difference oracle only calls the forward solver.
// Report changes of extremum and unresolved effects even when the central
// estimate agrees. Never treat a small arithmetic gap as a differentiability proof.
function suite(){
  const rows=[];
  const reasons={};
  const totals={systems:0,controls:0,discrete:0,probes:0,matched:0,flat:0,unresolved:0,disputed:0,
    samplesCompared:0,maxReplayGap:0,maxTimeGap:0,peakSlots:0,largestHistory:0,largestTape:0};
  for(const {id} of EXAMPLES){
    const a=assemble(example(id)),base=evaluate(a),goal=goalFor(a,base,{});
    const g=adjoint(a,base.run,goal),s=g.audit;
    const choices=rank(a,g,false);
    assert.equal(choices.length,a.controls.size);
    assert(s.peakSlots<=limits.local&&s.operations<=limits.operations&&s.history<=limits.history);
    totals.systems++;
    totals.controls+=choices.length;
    totals.samplesCompared+=s.replayed;
    totals.maxReplayGap=Math.max(totals.maxReplayGap,s.maxDifference);
    totals.peakSlots=Math.max(totals.peakSlots,s.peakSlots);
    totals.largestHistory=Math.max(totals.largestHistory,s.history);
    totals.largestTape=Math.max(totals.largestTape,s.operations);
    const row={id,quantity:goal.variable,statistic:goal.reading,controls:choices.length,ties:g.ties,
      cautions:g.notices.map(x=>x.kind).sort(),matched:0,flat:0,discrete:0,unresolved:0,disputed:0};
    const replay=designTrials(a);
    let first=true;
    for(const choice of choices){
      const {slope,path,low:x,integer}=choice.summary;
      const signal=timeline(choice,base.run.times);
      totals.maxTimeGap=Math.max(totals.maxTimeGap,signal.gap/Math.max(1,signal.mass));
      close(signal.gap/Math.max(1,signal.mass),0,1e-9);
      if(integer){row.discrete++;totals.discrete++;continue;}
      const h=Math.max(1e-4,Math.abs(x))*5e-6;
      const probe=delta=>{
        const overrides={[path]:x+delta};
        const trial=replay(overrides,false);
        const value=measure(a,trial.run,goal);
        if(first){
          const full=simulate(a.root.graph,{overrides,sampledForcing:a.book.sampledForcing});
          assert.equal(full.ok,true);
          assert.deepEqual(measure(a,full,goal),value);
        }
        totals.probes++;
        return value;
      };
      const lo=probe(-h),hi=probe(h);
      first=false;
      const value=g.reading.value;
      const left=(value-lo.value)/h,right=(hi.value-value)/h;
      const scale=Math.max(Math.abs(left),Math.abs(right),Math.abs(slope));
      const floor=256*Number.EPSILON*Math.max(1,Math.abs(value),Math.abs(lo.value),Math.abs(hi.value))/h;
      const moved=lo.at!==g.reading.at||hi.at!==g.reading.at;
      const differs=Math.max(Math.abs(left-slope),Math.abs(right-slope))>floor+scale*.0005;
      const status=moved||differs?"disputed":scale===0?"flat":scale<=4*floor?"unresolved":"matched";
      if(status==="disputed"){
        const key=moved?"extremum moved":g.ties?"tied samples":row.cautions.length?"conditional path":"other";
        reasons[key]=(reasons[key]??0)+1;
      }
      totals[status]++;
      row[status]++;
    }
    rows.push(row);
    if(process.env.FABRIC1_PROGRESS==="1")console.error(id,choices.length,row.disputed,totals.probes);
  }
  assert.equal(totals.probes,2*(totals.controls-totals.discrete));
  assert.equal(totals.matched+totals.flat+totals.unresolved+totals.disputed,totals.probes/2);
  return {totals,reasons,rows};
}

async function tests(){
  const results=[];
  for(const [id,request] of [
    ["drive",{setting:"control.regulator.kp",change:-.08}],
    ["tanks",{setting:"east.initial_volume",target:0,together:true,change:.25}],
    ["tanks",{setting:"east.initial_volume",target:{path:"header",reading:"end"},together:true,change:.25}],
    ["compute",{setting:"pool.base",change:.05}]
  ]){
    const a=assemble(example(id));
    const {report:r,book}=await review(a,request);
    assert.equal(Boolean(book),id!=="drive");
    assert.equal(r.check.status,id==="tanks"&&request.target===0?"disagreement":"matched");
    const first=r.trial.cases[0];
    if(id==="drive"){
      assert.equal(first.lost,1);
      assert.equal(first.met,1);
      close(first.after,55.29230722);
    }else close(evaluate(assemble(book)).run.series[r.goal.variable].at(-1),
      id==="tanks"&&request.target===0?100.04733347304:first.after);
    results.push({id,request,probe:r.check.status,slope:r.selected.slope,half:r.refined.slope,
      value:r.reading,predicted:r.trial.forecast,actual:first.after,lost:first.lost,restored:first.met,
      cases:r.trial.cases.length,permitted:Boolean(book)});
  }
  return results;
}
console.log(JSON.stringify({analytic:analytic(),...suite(),trials:await tests()},null,2));
