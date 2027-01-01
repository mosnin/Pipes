import {reserveTotal} from "../capacity";
import {fail} from "../format";
import {limits,type Index} from "./model";

export type Weights={prob:Float64Array;time:Float64Array;tail:Float64Array;omitted:number;mean:number};
export type Kernel={from:Uint32Array;to:Uint32Array;p:Float64Array;exit:Float64Array;mode:number};
export type Grid=ReturnType<typeof grid>;
type Values=ArrayLike<number>;

// The Poisson clock is bounded to keep the first mass representable.
// After k, consecutive terms have ratio at most mean / (k+2) starting
// at the first omitted term. Conditioning on N <= k preserves mass.
// This analytic bound is for truncation, not machine roundoff.
export function poisson(mean:number,period:number,count:number):Weights{
  if(!Number.isFinite(mean)||mean<0||mean>limits.mean)
    fail("Shorten the inspection period. Expected uniformization steps must be at most "+limits.mean+".");
  const w=[Math.exp(-mean)];
  let omitted=1;
  for(let k=0;k<256;k++){
    const next=w[k]*mean/(k+1);
    if(k+2>mean){
      omitted=next/(1-mean/(k+2));
      if(omitted*count<1e-13)break;
    }
    w.push(next);
  }
  if(omitted*count>=1e-13)fail("Reduce the rate or duration.");
  const z=w.reduce((a,b)=>a+b);
  const prob=Float64Array.from(w,v=>v/z);
  const time=new Float64Array(w.length),tail=new Float64Array(w.length);
  // Conditional on n clock ticks, the n+1 spacings have equal mean.
  let remaining=0,span=0;
  for(let k=w.length-1;k>=0;k--){
    span+=prob[k]*period/(k+1);
    remaining+=prob[k];
    time[k]=span;
    tail[k]=remaining;
  }
  return {prob,time,tail,omitted,mean};
}

function rates(x:Index,s:number,mode:number,put:(dest:number,rate:number)=>void){
  const teams=x.dispatch(s,mode);
  for(let i=0;i<x.slots;i++){
    const g=x.groups[i],inc=(x.sizes[i]-x.counts[s][i])*g.failPerHour;
    if(inc>0)put(s+x.steps[i],inc);
    if(teams[i])put(s-x.steps[i],teams[i]*g.repairPerHour);
  }
}

export function grid(x:Index){
  const {states,policies,dt,down}=x;
  let nu=0,edges=0;
  const roster={checked:0,engine:"" as ReturnType<typeof reserveTotal>["engine"]|""};
  const inputs=policies.map((_,mode)=>{
    const totals=new Float64Array(states);
    const from=new Uint32Array(states+1);
    for(let s=0;s<states;s++){
      // Verify every (state, ranking) before entering the clock. Pion
      // checks bounded sums if Wasm is allowed. Keep runtime details out
      // of the portable policy so cross-engine replay stays comparable.
      const crews=x.dispatch(s,mode);
      const check=reserveTotal(crews,x.model.crews);
      if(!check.fits||check.total!==Math.min(x.model.crews,x.failed[s])||crews.some((v,i)=>v>x.counts[s][i]))
        fail("Repair staffing disagrees with available crews or failed parts.");
      roster.engine=check.engine;roster.checked++;
      let r=0,n=1;
      rates(x,s,mode,(_dest,value)=>{r+=value;n++;});
      totals[s]=r;
      from[s+1]=from[s]+n;
      nu=Math.max(nu,r);
    }
    edges+=from[states];
    return {totals,from,mode};
  });
  const weights=poisson(nu*dt,dt,x.model.reviews);
  // One backward sweep and at most two sets of forward paths with
  // their first-crossing processes. Bound work before allocating scores.
  const work=edges*weights.prob.length*(1+5*x.model.reviews);
  if(work>limits.work)fail("This study needs "+work.toLocaleString("en-US")+" sparse updates. Reduce the number of states, clocks or policies.");
  const kernels:Kernel[]=inputs.map(({totals,from,mode})=>{
    const to=new Uint32Array(from[states]),p=new Float64Array(from[states]);
    const exit=new Float64Array(states);
    for(let s=0;s<states;s++){
      let j=from[s];
      to[j]=s;
      p[j++]=1-totals[s]/nu;
      rates(x,s,mode,(dest,value)=>{
        if(down[dest]!==down[s])exit[s]+=value;
        to[j]=dest;p[j++]=value/nu;
      });
    }
    return {mode,from,to,p,exit};
  });
  return {nu,kernels,weights,edges,work,roster};
}

// Positive combinations of P^k v. This is the backward value operator,
// with prob for an endpoint and time for a cumulative state reward.
export function backward(k:Kernel,weights:Float64Array,v:Values){
  const {from,to,p}=k;
  const out=new Float64Array(v.length);
  let f=Float64Array.from(v),g=new Float64Array(v.length);
  for(let step=0;step<weights.length;step++){
    const weight=weights[step];
    for(let s=0;s<out.length;s++)out[s]+=weight*f[s];
    if(step===weights.length-1)break;
    for(let s=0;s<out.length;s++){
      let value=0;
      for(let j=from[s];j<from[s+1];j++)value+=p[j]*f[to[j]];
      g[s]=value;
    }
    const tmp=g;g=f;f=tmp;
  }
  return out;
}

export function control(x:Index,g:Grid){
  const {kernels,weights}=g;
  const cost=kernels.map(k=>backward(k,weights.time,x.down));
  type Stage={choices:Uint8Array;score:Float64Array[];value:Float64Array};
  const stages:Stage[]=[];
  let next:Float64Array|undefined;
  for(let t=x.model.reviews-1;t>=0;t--){
    const score=kernels.map((k,i)=>{
      if(!next)return cost[i];
      const v=backward(k,weights.prob,next);
      for(let s=0;s<x.states;s++)v[s]+=cost[i][s];
      return v;
    });
    const choices=new Uint8Array(x.states),value=new Float64Array(x.states);
    // Stable ties keep the first listed priority rule.
    for(let s=0;s<x.states;s++){
      let i=0;
      for(let j=1;j<score.length;j++)if(score[j][s]<score[i][s])i=j;
      choices[s]=i;value[s]=score[i][s];
    }
    stages[t]={choices,score,value};
    next=value;
  }
  return stages;
}
export type Stages=ReturnType<typeof control>;
