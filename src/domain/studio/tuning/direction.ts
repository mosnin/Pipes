import {fail} from "../format";
import {faces} from "./faces";

export type Plane={offset:number;normal:number[]};
export type LocalStep={step:number[];weights:number[];prices:number[];upper:number;lower:number;
  gap:number;iterations:number;settled:boolean;pivots:number};

const dot=(a:number[],b:number[])=>a.reduce((s,x,j)=>s+x*b[j],0);
export const valueAt=(p:Plane,z:number[])=>p.offset+dot(p.normal,z);
export const clamp=(x:number,l:number,h:number)=>Math.max(l,Math.min(h,x));

/** A pairwise move can stall near a long, nearly flat edge.
 * Occasionally redistribute across the entire active face. For the
 * unclipped coordinates the negative dual Hessian is a Gram matrix.
 * Solve in differences from a pivot row to preserve the unit sum.
 * A ridge permits repeated planes. Keep a correction only on ascent. */
function correct(rows:Plane[],weights:number[],prices:number[],g:number[],mu:number,low:number[],high:number[],
  to:number,minimize:(g:number[])=>number[]){
  const pivot=weights.indexOf(Math.max(...weights));
  const indices=weights.map((_,i)=>i).filter(i=>i!==pivot&&(weights[i]>0||i===to));
  if(indices.length<2)return false;
  const rhs=indices.map(i=>prices[i]-prices[pivot]);
  const diffs=indices.map(i=>rows[i].normal.map((x,j)=>
    -g[j]/mu<low[j]||-g[j]/mu>high[j]?0:x-rows[pivot].normal[j]));
  const scale=Math.max(...diffs.map(d=>dot(d,d)/mu));
  const ridge=scale*1e-11+1e-12;
  const n=indices.length;
  const L=diffs.map(()=>Array<number>(n).fill(0));
  for(let i=0;i<n;i++){
    for(let j=0;j<=i;j++){
      let p=dot(diffs[i],diffs[j])/mu+(i===j?ridge:0);
      for(let k=0;k<j;k++)p-=L[i][k]*L[j][k];
      if(i===j&&!(p>0))return false;
      L[i][j]=i===j?Math.sqrt(p):p/L[j][j];
    }
  }
  for(let i=0;i<n;i++){
    for(let j=0;j<i;j++)rhs[i]-=L[i][j]*rhs[j];
    rhs[i]/=L[i][i];
  }
  for(let i=n-1;i>=0;i--){
    for(let j=i+1;j<n;j++)rhs[i]-=L[j][i]*rhs[j];
    rhs[i]/=L[i][i];
  }
  const d=weights.map(()=>0);
  for(const [j,i] of indices.entries()){
    d[i]=rhs[j];
    d[pivot]-=rhs[j];
  }
  let max=Infinity;
  for(const [i,v] of d.entries())if(v<0)max=Math.min(max,-weights[i]/v);
  if(!(max>0&&Number.isFinite(max)))return false;
  const move=d.map(x=>x*max);
  if(!(dot(move,prices)>1e-15))return false;
  const delta=g.map((_,j)=>rows.reduce((s,p,i)=>s+move[i]*p.normal[j],0));
  const constant=rows.reduce((s,p,i)=>s+move[i]*p.offset,0);
  const benefit=(t:number)=>constant+dot(delta,minimize(g.map((x,j)=>x+t*delta[j])));
  const step=largestAscent(1,benefit);
  if(step<1e-13)return false;
  for(const [i,w] of weights.entries())weights[i]=Math.max(0,w+step*move[i]);
  return true;
}
function largestAscent(right:number,benefit:(t:number)=>number){
  if(benefit(right)>=0)return right;
  let left=0;
  for(let k=0;k<52;k++){
    const mid=(left+right)/2;
    if(benefit(mid)>0)left=mid;
    else right=mid;
  }
  return right;
}
function normalize(weights:number[]){
  const total=weights.reduce((s,x)=>s+x,0);
  for(let i=0;i<weights.length;i++)weights[i]/=total;
}

/** Minimize max_i (b_i + a_i · z) + mu/2 ||z||² over a box containing
 * the origin. This is the local direction problem only. Signed losses and
 * trust radii are dimensionless. Use pairwise conditional gradients on
 * the dual simplex. Every feasible mixture lower-bounds the local optimum.
 * The maximum over rows at the returned step is a primal upper bound.
 *
 * The exact minimizer against a fixed mixture is a coordinatewise clip.
 * Moving mass from an active row to the most expensive row changes the
 * dual at the difference of those two rows evaluated at that minimizer.
 * This derivative is continuous and nonincreasing even at a box edge. */
export function direction(rows:Plane[],low:number[],high:number[],mu=.04):LocalStep{
  if(!low.length||low.length>12||low.length!==high.length||!rows.length||rows.length>33||
     !(mu>=.0001&&mu<=10)||low.some((l,j)=>!(l>=-2&&l<=0&&high[j]>=0&&high[j]<=2))||
     rows.some(p=>p.normal.length!==low.length||![p.offset,...p.normal].every(n=>Math.abs(n)<=1e10)))
    fail("Use finite local slopes and bounds within the numerical range of the design study.");
  const weights=rows.map(()=>0);
  const highest=(a:number[])=>a.indexOf(Math.max(...a));
  weights[highest(rows.map(r=>r.offset))]=1;
  const minimize=(g:number[])=>g.map((x,j)=>clamp(-x/mu,low[j],high[j]));
  let best:LocalStep|undefined;
  let pivots=0;
  for(let iteration=1;iteration<=320;iteration++){
    const g=low.map((_,j)=>rows.reduce((s,r,i)=>s+weights[i]*r.normal[j],0));
    const z=minimize(g);
    const prices=rows.map(p=>valueAt(p,z)),to=highest(prices);
    const from=prices.reduce((a,v,i)=>weights[i]>0&&(a<0||v<prices[a])?i:a,-1);
    const penalty=mu*dot(z,z)/2;
    const upper=prices[to]+penalty;
    const lower=dot(weights,prices)+penalty;
    const gap=Math.max(0,upper-lower);
    const settled=gap<=1e-8*Math.max(1,Math.abs(upper),Math.abs(lower));
    const current={step:z,weights:[...weights],prices,upper,lower,gap,iterations:iteration,settled,pivots};
    if(!best||gap<best.gap)best=current;
    if(settled)return current;
    if(iteration===24||from===to){
      pivots=faces(rows,low,high,mu,(point,raw,count)=>{
        const step=point.map((v,j)=>clamp(v,low[j],high[j]));
        const weights=raw.map(w=>Math.max(0,w));
        normalize(weights);
        if(!weights.every(Number.isFinite))return false;
        const prices=rows.map(p=>valueAt(p,step));
        const upper=Math.max(...prices)+mu*dot(step,step)/2;
        const grad=low.map((_,j)=>rows.reduce((s,r,i)=>s+weights[i]*r.normal[j],0));
        const at=minimize(grad);
        const lower=rows.reduce((s,r,i)=>s+weights[i]*r.offset,0)+dot(grad,at)+mu*dot(at,at)/2;
        const gap=Math.max(0,upper-lower);
        const tolerance=1e-8*Math.max(1,Math.abs(upper),Math.abs(lower));
        if(lower>upper+tolerance)return false;
        const settled=gap<=tolerance;
        if(!best||gap<best.gap)best={step,weights,prices,upper,lower,gap,iterations:iteration,settled,pivots:count};
        return settled;
      });
      if(best.settled||from===to)return {...best,pivots,iterations:iteration};
    }
    // A newly violated row can have a negative coefficient in the
    // unconstrained correction. Try the existing face before exchanging
    // one pair. This avoids a cycle of opening and removing a tiny row.
    if((iteration%3===0||iteration>24)&&(
      correct(rows,weights,prices,g,mu,low,high,to,minimize)||
      (weights[to]===0&&correct(rows,weights,prices,g,mu,low,high,-1,minimize)))){
      normalize(weights);
      continue;
    }
    const delta=rows[to].normal.map((x,j)=>x-rows[from].normal[j]);
    function benefit(t:number){
      const point=minimize(g.map((x,j)=>x+t*delta[j]));
      return rows[to].offset-rows[from].offset+dot(delta,point);
    }
    const right=largestAscent(weights[from],benefit);
    weights[from]-=right;
    weights[to]+=right;
    normalize(weights);
  }
  // Iteration limits are observable. An approximate direction must still
  // be replayed before the search can accept it.
  return {...best!,iterations:320,pivots};
}
