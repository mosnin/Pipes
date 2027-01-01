// Strict numeric projection for an optional MLflow export. Do not serialize
// arbitrary properties from an MCP reply, a goal, or a saved handoff.
// Exact decision arithmetic shared by the service, the browser worker and the offline kit.
/** Pr(X >= k) for a binomial X. Only used left of k/n, so the terms
 * in the upper tail decrease. Starting at k avoids huge binomial coefficients. */
function tail(n,k,p,logCoefficient) {
  let term=Math.exp(logCoefficient+k*Math.log(p)+(n-k)*Math.log1p(-p));
  let sum=term;
  for(let i=k;i<n && term>0;i++){
    term*=(n-i)/(i+1)*p/(1-p);
    sum+=term;
  }
  return sum;
}

/** One-sided Clopper-Pearson lower limit. Allocate 5% across all
 * policy, path and environment cells before looking at the trials.
 * Bonferroni does not require independence between paired cells. It does
 * require the binomial sampling model within each cell. Round down. */
export function simultaneousLower(n,k,cells,comparisons=1) {
  if(!Number.isInteger(n)||n<1||n>512||!Number.isInteger(k)||k<0||k>n||
     !Number.isInteger(cells)||cells<1||cells>192||!Number.isInteger(comparisons)||comparisons<1||comparisons>64)throw new RangeError("Invalid study counts.");
  if(!k)return 0;
  // Fixed allocation across the batch, including all reserved retests.
  const alpha=.05/(comparisons*cells);
  let a=0,b=k/n;
  if(k===n)a=Math.pow(alpha,1/n);
  else{
    let logCoefficient=0;
    for(let i=1;i<=Math.min(k,n-k);i++)logCoefficient+=Math.log((n+1-i)/i);
    for(let i=0;i<52;i++){
      const mid=(a+b)/2;
      if(tail(n,k,mid,logCoefficient)<=alpha)a=mid;
      else b=mid;
    }
  }
  return Math.max(0,Math.floor((a-1e-12)*1e6)/1e6);
}

const axes=[0,1,2];
const mean=(p,f)=>(p[0]*f[0]+p[1]*f[1]+p[2]*f[2])/100;
/** On the probability simplex the total variation budget is the amount
 * that can move. Fill a least successful regime, taking first from the
 * most successful. One destination always has room for every useful move.
 * No mass needs to travel between equal rates. This also produces a witness. */
export function adverse(center,rates,shift) {
  const weights=[...center];
  const [low,mid,high]=[...axes].sort((a,b)=>rates[a]-rates[b]||a-b);
  let remaining=shift;
  for(const i of [high,mid]){
    if(rates[i]===rates[low])continue;
    const move=Math.min(weights[i],remaining);
    weights[i]-=move;
    weights[low]+=move;
    remaining-=move;
  }
  return {weights,rate:mean(weights,rates),moved:shift-remaining};
}

/** Largest whole percentage-point radius with every direction admissible.
 * null means even the center misses the target. 100 covers the simplex. */
export function tolerance(center,rates,target) {
  let yes=-1,no=101;
  while(no-yes>1){
    const at=Math.floor((yes+no)/2);
    if(adverse(center,rates,at).rate>=target)yes=at;
    else no=at;
  }
  return yes<0?null:yes;
}

function checkFrontier(rows,n,cells,range,target,offset,claim) {
  const {mix,shift,comparisons=1}=range;
  check(exact(mix,3)&&mix[0]+mix[1]+mix[2]===100&&uint(shift,0,100)&&bounded(target,0,1));
  const cache=new Map();
  const lower=k=>{
    if(!cache.has(k))cache.set(k,simultaneousLower(n,k,cells,comparisons));
    return cache.get(k);
  };
  let worst=2,path,location,limit=100,miss=false;
  for(const [i,row] of rows.entries()){
    const rates=row.map(c=>lower(c[offset]));
    const {rate,weights}=adverse(mix,rates,shift);
    if(rate<worst){worst=rate;path=i+1;location=weights;}
    limit=Math.min(limit,tolerance(mix,rates,target)??-1);
    if(adverse(mix,row.map(c=>c[offset]/n),shift).rate<target)miss=true;
  }
  check(claim.path===path&&same(claim.mix,location)&&claim.limit===(limit<0?null:limit)&&
    bounded(claim.bound,0,1)&&Math.abs(claim.bound-worst)<1e-12);
  return miss?"miss":worst<target?"uncertain":"supported";
}

function sequence(steps,readings,state){
  const plan=steps.map(s=>s[0]);
  const allowed=[[0,3,4,3],[1,2,3,4,3],[2,3,4,3],[3,4,3]];
  check(allowed.some(route=>plan.every((key,i)=>route[i]===key)));
  check(steps.every(([,ok],i)=>ok===1||(state==="stopped"&&i===steps.length-1)));
  check(steps.length||state==="paused"||state==="stopped");
  if(plan.includes(4))check(readings[0]?.verdict==="review");
  if(readings.length===2){
    const [a,b]=readings;
    check(a.target===b.target&&a.trials===b.trials&&a.rows.length===b.rows.length&&
      same(b.policies[0],a.policies[1]));
  }
  if(["current","confirmed","proposal"].includes(state)){
    check(plan.at(-1)===3&&readings.length===(state==="confirmed"?2:1));
    check(readings.at(-1).verdict===(state==="proposal"?"review":"unchanged"));
  }
}

const uint=(v,lo=0,hi=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
const bounded=(v,lo,hi)=>typeof v==="number"&&Number.isFinite(v)&&v>=lo&&v<=hi;
const list=(v,n)=>Array.isArray(v)&&v.length===n;
const exact=(v,n)=>list(v,n)&&Array.from(v).every(x=>uint(x));
const same=(v,w)=>list(v,w.length)&&w.every((n,i)=>v[i]===n);
const check=ok=>{if(!ok)throw new Error("check_study_counts");};
const choices=["previous_hold","regression","miss","uncertain","review","unchanged"];
const states=["pending","stopped","paused","held","proposal","current","confirmed"];
const methods=["design_system","draft_system","evaluate_system","get_evaluation","refine_system"];

export function countsFor(raw,f,range){
  check(raw&&uint(raw.original,0,1)&&list(raw.policies,2)&&uint(f.paths,1,32)&&
    uint(f.trials,96,256)&&list(raw.rows,f.paths)&&choices.includes(f.verdict));
  const policies=Array.from(raw.policies,p=>{
    check(list(p,2)&&uint(p[0],1,32)&&uint(p[1],1,4));
    return [p[0],p[1]];
  });
  const unchanged=same(policies[0],policies[1]);
  const cells=(unchanged?3:6)*f.paths;
  if(f.cells!==undefined)check(f.cells===cells);
  let gains=0,losses=0;
  const rows=Array.from(raw.rows,path=>{
    check(list(path,3));
    return Array.from(path,cell=>{
      check(exact(cell,14));
      const [gain,loss,cur,,,,,,prop]=cell;
      // Gains flip failure to success, losses flip success to failure.
      check(cur+gain===prop+loss&&loss<=cur&&gain<=f.trials-cur);
      for(const offset of [2,8])
        check(cell.slice(offset,offset+4).reduce((n,x)=>n+x,0)===f.trials);
      if(unchanged)check(!gain&&!loss&&same(cell.slice(2,8),cell.slice(8)));
      gains+=gain;losses+=loss;
      return Array.from(cell);
    });
  });
  check(gains===f.gains&&losses===f.losses);
  checkFrontier(rows,f.trials,cells,range,f.target,2,f.current);
  const predicted=checkFrontier(rows,f.trials,cells,range,f.target,8,f.proposed);
  const verdict=!raw.original?"previous_hold":losses?"regression":predicted!=="supported"?predicted:
    unchanged?"unchanged":"review";
  check(f.verdict===verdict);
  return {original:raw.original,policies,rows};
}

function project(f,range){
  const counts=countsFor(f.counts,f,range);
  check(bounded(f.target,0,1));
  function edge(b){
    check(uint(b.path,1,f.paths)&&bounded(b.bound,0,1)&&exact(b.mix,3)&&b.mix[0]+b.mix[1]+b.mix[2]===100&&
      (b.limit===null||uint(b.limit,0,100)));
    return [b.path,b.bound,b.limit??-1,...b.mix];
  }
  return {target:f.target,trials:f.trials,verdict:f.verdict,current:edge(f.current),proposed:edge(f.proposed),...counts};
}

/** No spread of caller-controlled objects or unbounded text. Omit all
 * record IDs and even the user's short batch labels. Slot ordinal is local. */
export function schedulingMetrics(result){
  const batch=result?.format==="fabric1.study-batch-result.v1";
  check(batch||result?.format==="fabric1.study-result.v1");
  const {mix,shift}=result;
  const comparisons=result.comparisons??1;
  check(exact(mix,3)&&mix[0]+mix[1]+mix[2]===100&&uint(shift,0,100)&&uint(comparisons,1,64));
  const items=batch?result.rows:[{status:result.status,result}];
  check(Array.isArray(items)&&uint(items.length,1,32)&&(!batch||comparisons>=items.length*2));
  let calls=0,studies=0;
  const rows=Array.from(items,slot=>{
    const outcome=slot.status;
    check(states.includes(outcome));
    const r=slot.result;
    if(outcome==="pending"){
      check(!r);
      return {outcome,steps:[],readings:[]};
    }
    check(r?.format==="fabric1.study-result.v1"&&outcome===r.status&&same(r.mix,mix)&&
      r.shift===shift&&(r.comparisons??1)===comparisons&&Array.isArray(r.steps)&&r.steps.length<=5);
    const steps=Array.from(r.steps,s=>{
      const key=methods.indexOf(s.tool);
      check(key>=0&&typeof s.ok==="boolean"&&uint(s.elapsedMs,0,86400000));
      calls++;
      return [key,s.ok?1:0,s.elapsedMs];
    });
    const readings=[r.initial,r.confirmation].filter(Boolean).map(f=>project(f,{mix,shift,comparisons}));
    check(!r.confirmation||r.initial);
    check(readings.length===steps.filter(([k,ok])=>k===3&&ok===1).length);
    sequence(steps,readings,outcome);
    studies+=readings.length;
    return {outcome,steps,readings};
  });
  const budget=batch?result.budget:5,parallel=batch?result.parallel:1,peak=batch?result.peak:1;
  check(studies&&uint(budget,1,160)&&uint(parallel,1,4)&&uint(peak,1,Math.min(parallel,rows.filter(r=>r.outcome!=="pending").length))&&calls<=budget&&(!batch||result.calls===calls));
  return {format:"fabric1.schedule-metrics.v1",batch:batch?1:0,mix:Array.from(mix),shift,comparisons,
    budget,parallel,peak,calls,rows};
}
