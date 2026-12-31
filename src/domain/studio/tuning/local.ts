import type {Assembly} from "../assemble";
import type {Result} from "../evaluate";
import {ModelError} from "../format";
import {adjoint} from "../adjoint/reverse";
import {finite} from "../adjoint/selection";
import type {Axis,Observation,Requirement} from "./bounds";
import {direction,type Plane} from "./direction";

type Line=Plane&{condition:number;goal:number;side:"min"|"max"};
export type Model={lines:Line[];slopes:number;branched:number[];tied:number[];skipped?:string};

/** Differentiate the most stressed readings first. Every threshold is
 * still checked on each simulated candidate, even if omitted here. */
export function model(assemblies:Assembly[],runs:Result[],obs:Observation[],checks:Requirement[],axes:Axis[],allow:number){
  const m:Model={lines:[],slopes:0,branched:[],tied:[]};
  const order=obs.map((x,i)=>({i,score:x.score})).sort((a,b)=>b.score-a.score||a.i-b.i);
  for(const {i} of order.slice(0,Math.min(16,allow))){
    const {goal,scale,min,max}=checks[i%checks.length];
    const {value,condition}=obs[i];
    const a=assemblies[condition],run=runs[condition];
    try{
      m.slopes++;
      const g=adjoint(a,run.run,a.goals[goal]);
      if(g.notices.length)m.branched.push(i);
      if(g.ties)m.tied.push(i);
      const table=new Map(g.derivatives.map(d=>[d.path,d.slope]));
      const normal=axes.map(d=>finite(d.scale/scale*d.members.reduce((s,p)=>s+table.get(p.path)!,0)));
      if(max!==undefined)m.lines.push({condition,goal,side:"max",normal,offset:(value-max)/scale});
      if(min!==undefined)m.lines.push({condition,goal,side:"min",normal:normal.map(x=>-x),offset:(min-value)/scale});
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      m.skipped=e.message;
      break;
    }
  }
  return m;
}

export function bounds(axes:Axis[],x:number[],radius:number){
  return {low:axes.map((a,i)=>Math.min(0,Math.max(-radius,-a.down/a.scale-x[i]))),
    high:axes.map((a,i)=>Math.max(0,Math.min(radius,a.up/a.scale-x[i])))};
}

export function solve(m:Model,axes:Axis[],x:number[],radius:number){
  if(!m.lines.length)return;
  const {low,high}=bounds(axes,x,radius);
  // A slight interior aim avoids repeatedly grazing physical bounds.
  // It changes neither the stored requirements nor the replay verdict.
  const floor={offset:-.005,normal:x.map(()=>0)};
  const q=direction([...m.lines,floor],low,high);
  const predicted=Math.max(...q.prices.slice(0,-1));
  const pressures=m.lines.flatMap(({condition,goal,side,offset,normal},i)=>{
    const weight=q.weights[i];
    if(weight<=1e-10)return [];
    return [{condition,goal,side,weight,offset,normal,predicted:q.prices[i]}];
  }).sort((a,b)=>b.weight-a.weight);
  const proof={pressures,interior:q.weights.at(-1)!,lower:q.lower,upper:q.upper,gap:q.gap,
    settled:q.settled,iterations:q.iterations,pivots:q.pivots};
  return {proof,predicted,step:q.step};
}

export type Prediction=NonNullable<ReturnType<typeof solve>>;

export function poll(axes:Axis[],x:number[],radius:number){
  const {low,high}=bounds(axes,x,radius);
  const moves=axes.flatMap((_,j)=>[low[j],high[j]].filter(v=>v!==0)
    .map(v=>x.map((_,k)=>k===j?v:0)));
  if(axes.length<2)return moves;
  // A station in series with a saturated carrier cannot raise deliveries
  // on its own. Check joint moves before spending the budget on axes.
  // Distinct nonzero binary columns give all four sign choices per pair
  // over a complete block. Clipping and an early stop can reduce coverage.
  const width=2**Math.ceil(Math.log2(axes.length+1));
  const corners=[high,low];
  for(let code=1;code<width;code++){
    corners.push(x.map((_,j)=>{
      let parity=0;
      for(let n=code&(j+1);n;n>>=1)parity^=n&1;
      return parity?low[j]:high[j];
    }));
  }
  return [corners[0],corners[1],...moves,...corners.slice(2)];
}
