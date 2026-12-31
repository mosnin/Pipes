import {readFileSync,writeFileSync} from "node:fs";
// A finite comparison in one and two dimensions. The production solver
// searches on a simplex of requirement weights. This verifier works in
// the space of candidate parameter changes and considers all active
// boundaries of each quadratic piece.
import assert from "node:assert/strict";
import {createJiti} from "jiti";
import {resolve} from "node:path";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {direction}=load("@/domain/studio/tuning/direction");

function oracle(rows,x,y,u,v,mu){
  const cuts=[[1,0,x],[1,0,y],[0,1,u],[0,1,v]];
  let answer=Infinity;
  function sample(a,b){
    if(a<x-1e-10||a>y+1e-10||b<u-1e-10||b>v+1e-10)return;
    a=Math.max(x,Math.min(y,a));
    b=Math.max(u,Math.min(v,b));
    let high=-Infinity;
    for(const [c,d,e] of rows)high=Math.max(high,c+d*a+e*b);
    answer=Math.min(answer,high+mu*(a*a+b*b)/2);
  }
  for(const [c,d,e] of rows){
    const lines=cuts.slice();
    for(const [f,g,h] of rows)if(d!==g||e!==h)lines.push([g-d,h-e,c-f]);
    // Interior minimum, its projection onto every boundary, and
    // intersections of all pairs of boundary lines.
    const a=-d/mu,b=-e/mu;
    sample(a,b);
    for(const [r,s,t] of lines){
      const q=(t-r*a-s*b)/(r*r+s*s);
      sample(a+q*r,b+q*s);
      for(const [i,j,k]of lines){
        const det=r*j-s*i;
        if(det!==0)sample((t*j-s*k)/det,(r*k-t*i)/det);
      }
    }
  }
  assert.ok(Number.isFinite(answer));
  return answer;
}

export function compare(count=2048){
  let state=115123;
  const rand=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  const measure={problems:count,planes:0,settled:0,largestError:0,largestGap:0,lowerViolations:0,upperViolations:0};
  for(let k=0;k<count;k++){
    const n=1+rand(8);
    const rows=Array.from({length:n},()=>[rand(7)-3,(rand(31)-15)/2,(rand(31)-15)/2]);
    const low=[-rand(9)/8,k%3===0?0:-rand(9)/8],high=[rand(9)/8,k%3===0?0:rand(9)/8];
    const mu=[.04,.125,.25,1][k%4];
    const input=rows.map(([offset,d,e])=>({offset,normal:[d,e]}));
    const {step,weights,lower,upper,gap,settled}=direction(input,low,high,mu);
    const exact=oracle(rows,low[0],high[0],low[1],high[1],mu);
    assert.ok(weights.every(w=>w>=0)&&Math.abs(weights.reduce((s,w)=>s+w,0)-1)<1e-11);
    assert.ok(step.every((v,j)=>v>=low[j]&&v<=high[j]));
    let constant=0,p=0,q=0;
    for(const [i,[c,d,e]] of rows.entries()){
      constant+=c*weights[i];
      p+=d*weights[i];
      q+=e*weights[i];
    }
    const min=(d,j)=>Math.min(...[low[j],high[j],-d/mu].filter(x=>x>=low[j]&&x<=high[j]).map(x=>d*x+mu*x*x/2));
    const bound=constant+min(p,0)+min(q,1);
    assert.ok(Math.abs(bound-lower)<1e-10);
    const [a,b]=step;
    const trial=Math.max(...rows.map(([c,d,e])=>c+d*a+e*b))+mu*(a*a+b*b)/2;
    assert.ok(Math.abs(trial-upper)<1e-10);
    if(lower>exact+1e-9)measure.lowerViolations++;
    if(upper<exact-1e-9)measure.upperViolations++;
    if(settled)measure.settled++;
    measure.largestGap=Math.max(gap,measure.largestGap);
    if(Math.abs(upper-exact)>measure.largestError){
      measure.largestError=Math.abs(upper-exact);
      if(process.env.FABRIC1_PROGRESS==="1")console.error("gap",k,measure.largestError,JSON.stringify({rows,low,high,mu,lower,upper,step,weights,exact}));
    }
    measure.planes+=n;
  }
  assert.equal(measure.lowerViolations+measure.upperViolations,0);
  return measure;
}

// Construct higher-dimensional models with a known minimizing point.
// Equal weights on the first active planes give a subgradient opposing
// the quadratic force. At a bound the remaining derivative points inward
// in the sense that every feasible direction has nonnegative derivative.
function known(count){
  let state=631807;
  const rand=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  const input={count,models:[],bad:0,failures:0,settled:0,planes:0,clipped:0,iterations:0,pivots:0,usedFaces:0,largestGap:0,largestRelativeError:0};
  const scales=[.125,1,16,256,4096];
  for(const scale of scales){
    const group={scale,problems:0,axes:0,active:0,tight:0,upper:0,lower:0,settled:0,maxError:0,maxGap:0,largestDrop:0};
    input.models.push(group);
    for(let k=0;k<count;k++){
      const mu=.04,target=(rand(101)-50)/8;
      const d=3+rand(10),n=2+rand(32),active=1+rand(Math.min(n,d+1));
      const vec=fn=>Array.from({length:d},(_,i)=>fn(i));
      const low=vec(()=>-rand(9)/8),high=vec(()=>rand(9)/8);
      const z=vec(i=>low[i]+(high[i]-low[i])*rand(5)/4);
      const slope=vec(i=>-mu*z[i]+(z[i]===low[i]?1:z[i]===high[i]?-1:0)*(rand(9)/8));
      const rows=[],sum=vec(()=>0);
      for(let j=0;j<n;j++){
        const normal=vec(i=>j===active-1?active*slope[i]-sum[i]:(rand(257)-128)*scale/128);
        for(let i=0;i<d;i++)sum[i]+=normal[i];
        const height=target-(j>=active?(1+rand(32))/16:0);
        const offset=normal.reduce((s,x,i)=>s-x*z[i],height);
        rows.push({normal,offset});
      }
      const exact=target+mu*z.reduce((s,x)=>s+x*x,0)/2;
      const {step,weights,lower,upper,gap,settled,iterations,pivots}=direction(rows,low,high,mu);
      // Recompute both bounds without relying on any solver inner loop.
      const cost=vec(i=>rows.reduce((s,p,j)=>s+weights[j]*p.normal[i],0));
      const base=rows.reduce((s,p,j)=>s+weights[j]*p.offset,0);
      const best=cost.reduce((s,c,i)=>{
        const choices=[low[i],high[i]];
        if(low[i]*mu<-c&&high[i]*mu>-c)choices.push(-c/mu);
        return s+Math.min(...choices.map(v=>v*c+v*v*mu/2));
      },base);
      const trial=Math.max(...rows.map(p=>p.normal.reduce((s,c,i)=>s+c*step[i],p.offset)))+
        step.reduce((s,x)=>s+x*x,0)*mu/2;
      assert.ok(Math.abs(best-lower)<1e-9);
      assert.ok(Math.abs(trial-upper)<1e-9);
      assert.ok(gap>=0&&Math.abs(upper-lower-gap)<1e-9);
      const error=(upper-exact)/Math.max(1,Math.abs(exact));
      const toll=1e-9*Math.max(1,Math.abs(exact));
      if(lower>exact+toll)group.lower++;
      if(upper<exact-toll)group.upper++;
      group.maxError=Math.max(group.maxError,error);
      group.maxGap=Math.max(group.maxGap,gap);
      group.largestDrop=Math.max(group.largestDrop,exact-lower);
      group.problems++; group.axes+=d; group.active+=active; group.settled+=Number(settled);
      group.tight+=Number(error<=1e-8);
      if(error>input.largestRelativeError){
        input.largestRelativeError=error;
        if(process.env.FABRIC1_PROGRESS==="1")console.error("high",scale,k,d,n,active,gap,error,exact,upper);
      }
      input.largestGap=Math.max(gap,input.largestGap);
      input.clipped+=z.filter((x,i)=>x===low[i]||x===high[i]).length;
      input.settled+=Number(settled);
      input.planes+=n;
      input.iterations+=iterations;
      input.pivots+=pivots;
      input.usedFaces+=Number(pivots>0);
      assert.ok(weights.every(w=>w>=0)&&Math.abs(weights.reduce((s,w)=>s+w,0)-1)<1e-11);
      assert.ok(step.every((v,i)=>v>=low[i]&&v<=high[i]));
    }
    input.bad+=group.lower+group.upper;
    input.failures+=group.problems-group.settled;
    if(process.env.FABRIC1_PROGRESS==="1")console.error(JSON.stringify(group));
  }
  assert.equal(input.bad,0);
  assert.equal(input.failures,0);
  return input;
}

// A second implementation of the example's two equations of motion.
// Solve the mass matrix for both accelerations. No graph evaluation,
// compiler, units parser, stock integration or measurement code is shared.
function pendulum(m,dt,deltas){
  const [gain,damping,sway,lead]=[85,118,0,0].map((x,i)=>x+deltas[i]);
  function rhs([x,t,v,w,f]){
    const c=Math.cos(t),s=Math.sin(t);
    const a=f-14*v+m*s*w*w,b=-9.81*s-.08*w;
    const det=48+m-m*c*c;
    const drive=gain*(1.6-x)+sway*t+lead*w-damping*v;
    return [v,w,(a-m*c*b)/det,((48+m)*b-c*a)/det,(Math.max(-44,Math.min(44,drive))-f)/.14];
  }
  let state=[0,0,0,0,0],area=0,angle=0,position=0,velocity=0,peak=0;
  const stages=Math.round(12/dt);
  for(let j=0;j<=stages;j++){
    const [x,t,v,w]=state;
    const error=Math.abs(1.6-x-Math.sin(t)),speed=Math.abs(v+w*Math.cos(t));
    area+=dt*error*(j===0||j===stages ? .5 : 1);
    angle=Math.max(angle,Math.abs(t));
    peak=Math.max(peak,speed);
    if(j*dt>=9){
      position=Math.max(position,error);
      velocity=Math.max(velocity,speed);
    }
    if(j===stages)break;
    const add=(k,d)=>state.map((x,i)=>x+k[i]*d);
    const a=rhs(state),b=rhs(add(a,dt/2)),c=rhs(add(b,dt/2)),d=rhs(add(c,dt));
    state=state.map((x,i)=>x+dt*(a[i]+2*(b[i]+c[i])+d[i])/6);
  }
  return [area,angle,position,velocity,peak];
}

const limits=[2.9,.2,.005,.003,1.3];
const initial=[0,0,0,0];
function verifyReadings(r,masses){
  assert.equal(r.validation.cases.length,2*masses.length);
  const checks=r.validation.findings;
  let error=0,compared=0;
  for(const [i,c] of r.validation.cases.entries()){
    const dt=c.fine ? .025 : .05;
    const left=pendulum(masses[i>>1],dt,initial);
    const right=pendulum(masses[i>>1],dt,r.deltas);
    const rows=checks.filter(row=>row.case===i);
    assert.equal(rows.length,5);
    for(const [k,row] of rows.entries()){
      error=Math.max(error,Math.abs(row.before-left[k]),Math.abs(row.after-right[k]));
      compared+=2;
      assert.equal(row.goal,k);
      assert.equal(["met","kept"].includes(row.status),right[k]<=limits[k]);
    }
    assert.equal(c.passed,right.filter((v,j)=>v<=limits[j]).length);
  }
  assert.ok(error<1e-11);
  return {compared,error};
}

function judge(deltas){
  const results=[];
  for(const dt of [.05,.025,.0125,.00625]){
    let band=0,beyond=0,firstMiss,peak=-1,limiting;
    for(let i=0;i<=96;i++){
      const kg=12+i/16,values=pendulum(kg,dt,deltas);
      const high=Math.max(...values.map((v,j)=>v/limits[j]));
      if(i<=64&&high>peak){
        peak=high;
        limiting={kg,goal:values.findIndex((v,j)=>v/limits[j]===high)};
      }
      if(high<=1){
        if(i<=64)band++;
        else beyond++;
      }else if(!firstMiss)firstMiss={kg,goal:values.findIndex((v,j)=>v>limits[j])};
    }
    results.push({dt,inside:band,beyond,firstMiss,peak,limiting});
  }
  return results;
}

const {assemble}=load("@/domain/studio/assemble");
const {example}=load("@/domain/studio/examples");
const {tune}=load("@/domain/studio/tuning/search");
const {metrics}=load("@/domain/studio/tuning/metrics");
const {craneStudy,fullLoad,middleLoad,packingStudy,driveStudy,dispatchStudy}=load("@/domain/studio/tuning/examples");

async function study(id,request,name){
  const {report:r}=await tune(assemble(example(id)),request);
  const json=JSON.stringify(metrics(r),null,2)+"\n";
  const output="connectors/mlflow/examples/tuning-"+name+".json";
  if(process.argv.includes("--write"))writeFileSync(output,json);
  else assert.equal(readFileSync(output,"utf8"),json);
  return r;
}

function summary(r){
  return {status:r.status,stop:r.stop,selected:r.used,replayed:r.reserved,rounds:r.history.length,
    attempts:r.attempts.length,deltas:r.deltas,cases:r.validation.cases.map(x=>[x.kind,x.before,x.passed])};
}
const test=await study("crane",craneStudy,"held");
const improved=await study("crane",{settings:craneStudy.settings,design:[fullLoad],reserved:[middleLoad]},"crane");
const shared=await study("packing",packingStudy,"packing");
const unavailable=await study("drive",driveStudy,"drive");
const dispatch=await study("regulator",dispatchStudy,"surge");
assert.equal(test.status,"held");
assert.equal(test.validation.cases[2].passed,4);
assert.ok(improved.draft&&improved.validation.findings.length===30);
assert.equal(shared.status,"eligible");
assert.deepEqual(shared.deltas,[2.5,4]);
assert.equal(unavailable.status,"held");
const crane={coarseAndFine:[verifyReadings(test,[12,16]),verifyReadings(improved,[12,16,14])],
  loads:{from:12,through:16,to:18,increment:1/16},initial:judge(initial),held:judge(test.deltas),accepted:judge(improved.deltas)};
const local=compare(16384);
assert.equal(local.settled,local.problems);
const high=known(4096);
const results={high,local,crane,reviews:[test,improved,shared,unavailable,dispatch].map(summary)};
console.log(JSON.stringify(results,null,2));
