import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createJiti} from "jiti";
import {resolve} from "node:path";

// For the fleet example, project onto the mean backlog, report and
// command. Subtracting -I leaves a cyclic matrix B with B^3 = -g I.
// The difference between the two queues is exp(-t) for these initial
// conditions. The initial mean report is the only uncertain quantity
// appearing in either backlog. No solver or graph code enters here.
function exact(g,initial){
  const a=Math.cbrt(g),slow=a/2-1,fast=-a-1,w=Math.sqrt(3)*a/2;
  const c=(.5-a*initial)/3,d=(1+a*initial)/3,f=-2*w*initial/3;
  const amplitude=Math.hypot(d,f);
  return {
    at(t){
      const s=Math.exp(slow*t)*(d*Math.cos(w*t)+f*Math.sin(w*t))+c*Math.exp(fast*t);
      const z=.5*Math.exp(-t);
      return [s+z,s-z];
    },
    after(t){
      return slow<0?Math.abs(c)*Math.exp(fast*t)+amplitude*Math.exp(slow*t)+.5*Math.exp(-t):null;
    },
    curvature:.5+Math.abs(c)*fast**2+Math.exp(Math.max(0,slow*24))*amplitude*(slow**2+w**2),
    growth:slow
  };
}

function peaks(g,initial,dt){
  const solution=exact(g,initial),q=[-Infinity,-Infinity];
  for(let i=0;i<=Math.round(24/dt);i++){
    const y=solution.at(i*dt);
    for(let j=0;j<2;j++)q[j]=Math.max(q[j],y[j]);
  }
  return q;
}

function checkRegion(g,l,h){
  const step=1/512;
  const ends=[l,h].map(mean=>{
    const solution=exact(g,mean),maximum=Math.max(...peaks(g,mean,step));
    // Linear interpolation on an interval of length t deviates by
    // at most max |q''| t^2 / 8 in exact arithmetic. Report separately
    // from the sampled maximum and the optional decaying tail.
    const interpolation=solution.curvature*step*step/8;
    let first=null;
    for(let i=1;i<=144*128&&solution.growth>0;i++){
      const t=24+i/128,worst=Math.max(...solution.at(t));
      if(worst>1.5){first={time:t,value:worst};break;}
    }
    return {mean,maximum,interpolation,tail:solution.after(24),first};
  });
  return {g,l,h,step,growth:exact(g,0).growth,ends};
}

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {example}=load("@/domain/studio/examples");
const {dispatchLimit,dispatchFocus,dispatchGrid,craneGrid}=load("@/domain/studio/tuning/examples");
const {metrics}=load("@/domain/studio/tuning/metrics");
const {tune}=load("@/domain/studio/tuning/search");
const base=assemble(example("regulator"));
const cases=[
  ["wide",dispatchLimit],
  ["joint",dispatchGrid],
  ["corners",dispatchFocus],
  ["stopped",{...dispatchLimit,challenge:{...dispatchLimit.challenge,refinements:1}}],
  ["decay",{...dispatchLimit,stability:"required"}],
  ["adverse",{settings:dispatchGrid.settings,stability:"required",
    challenge:{factors:["east","west"].map(region=>({path:region+".monitor.start",values:[0,-.5]}))},
    reserved:[{name:"Critical",values:[{path:"east.queue.start",value:2}]}]}],
  ["grid",craneGrid]
];

const result={format:"fabric1.refinement.review.v1",accounting:[],comparisons:[],regions:[]};

function readInput(r,name){
  const grid=r.exchange.points.find(c=>c.name===name);
  if(grid)return grid.changes;
  const other=r.request.reserved.find(c=>c.name===name);
  if(other)return Object.fromEntries(other.values.map(e=>[e.path,e.value]));
  assert.equal(name,"Base");
  return {};
}

function verify(r,name){
  const {exchange:e}=r;
  const gain=10+r.deltas[0];
  const errors=[0,0];
  let readings=0,decisions=0,models=0;
  function mean(s){return ((s["east.monitor.start"]??0)+(s["west.monitor.start"]??0))/2;}
  function compare(x,y,fine){
    errors[+fine]=Math.max(errors[+fine],Math.abs(x-y));
    readings++;
  }
  // Compare each proposal independently of the final release. Either
  // region can be limiting, and the complete table is needed to know
  // whether the selected point has the largest violation.
  for(const p of e.passes){
    const g=10+p.deltas[0];
    const screened=p.response.rows;
    let max=-Infinity,worst;
    for(const sample of [...p.conditions,...screened]){
      const s=e.points[sample.slot]?.changes??{};
      const expected=peaks(g,mean(s),.05);
      compare(sample.value,expected[sample.goal],false);
      assert.equal(sample.misses,expected.filter(v=>v>1.5).length);
      const value=Math.max(...expected);
      if(sample.slot>=0&&!p.training.includes(sample.slot)&&value>max){max=value;worst=sample.slot;}
    }
    if(screened.length){
      assert.equal(p.response.promote,max>1.5?worst:undefined);
      decisions++;
    }
  }
  for(const [i,c] of r.validation.cases.entries()){
    const inputs=readInput(r,c.name),dt=c.fine ? .025 : .05;
    const before=peaks(10,mean(inputs),dt),after=peaks(gain,mean(inputs),dt);
    const rows=r.validation.findings.filter(x=>x.case===i);
    assert.equal(rows.length,2);
    for(const row of rows){
      compare(row.before,before[row.goal],c.fine);
      compare(row.after,after[row.goal],c.fine);
    }
    assert.equal(c.passed,after.filter(v=>v<=1.5).length);
  }
  for(const c of r.stability.cases){
    for(const [g,value] of [[10,c.before],[gain,c.after]]){
      // Two regions, three identical lags. Three roots at -1 and
      // three roots of (lambda+1)^3 + g. The conjugate pair is
      // growing for g > 8 and imaginary at exactly 8.
      assert.deepEqual(value.counts,{axis:g===8?2:0,growing:g>8?2:0,decaying:g<8?6:4});
      models++;
    }
  }
  result.comparisons.push({name,gain,decisions,models,readings,coarse:errors[0],fine:errors[1]});
  assert.ok(errors[0]<.001&&errors[1]<.0001);
  if(["wide","decay"].includes(name)){
    const region=checkRegion(gain,-.55,.25);
    assert.ok(region.ends.every(e=>e.maximum+e.interpolation<1.5));
    if(name==="wide")assert.ok(region.ends.every(e=>e.first&&e.first.time>24));
    else assert.ok(region.ends.every(e=>e.tail!==null&&e.tail<1.5));
    result.regions.push(region);
  }
}

for(const [name,input] of cases){
  const source=name==="grid"?assemble(example("crane")):base;
  const {report:r}=await tune(source,input);
  const packet=JSON.stringify(metrics(r),null,2)+"\n";
  const file="connectors/mlflow/examples/tuning-"+name+".json";
  if(process.argv.includes("--write"))writeFileSync(file,packet);
  else assert.equal(readFileSync(file,"utf8"),packet);
  const e=r.exchange;
  const spent=e.passes.reduce((n,p)=>n+(1+p.training.length)*(1+p.proposals)+p.slopes+p.response.rows.length,0);
  assert.equal(spent,r.used);
  assert.equal(r.reserved,4+6*(r.validation.cases.length/2-1));
  assert.ok(spent+r.reserved<=r.budget);
  assert.equal(!!r.draft,!["stopped","adverse"].includes(name));
  result.accounting.push({name,passes:e.passes.length,added:e.added,used:r.used,reserved:r.reserved,
    changes:r.deltas,paired:r.validation.cases.length/2,issues:r.validation.cases.filter(c=>c.issue).length,
    eligible:!!r.draft});
  // The independent model uses exactly the default 1 and 0 initial
  // backlogs. The deliberately different adverse test is excluded.
  if(name!=="grid"&&name!=="adverse")verify(r,name);
}

console.log(JSON.stringify(result,null,2));
