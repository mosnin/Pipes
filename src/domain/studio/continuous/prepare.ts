import {add,apply,band,ceiling,guard,hi,inside,ladder,max,posDot,timesUp,transpose,unit} from "./algebra";
import type {Model} from "./model";
import {exact} from "./output";
import {filter} from "./filter";
import {scaled} from "./curvature";

export function prepare(m:Model){
  const dt=band(m.dt),powers=ladder(m.a,dt,m.plan.intervals);
  const at=transpose(m.a),cover=inside(m.a,dt);
  const init=transpose(m.starts),held=transpose(m.held);
  // A x(t) + b = exp(t A) (A x(0) + b) for the held part.
  const speeds=init.map((base,k)=>add(apply(m.a,base),held[k]));
  const step=dt[1],factor=ceiling(timesUp(step,step),8n);
  const final=transpose(powers[powers.length-1].e).map(row=>row.map(hi));
  const depth=m.work.depth;
  return {at,cover:transpose(cover),powers,init,held,step,factor,final,speeds,
    depth,scaled:scaled(at,step,depth)};
}
export type Basis=ReturnType<typeof prepare>;

export function specialize(m:Model,b:Basis,q:Model["probes"][number]){
  const {constants,quiet}=filter(m,q),cover=transpose(b.cover);
  const v=m.states.map((_,j)=>guard(b.speeds.reduce((s,row,k)=>s+(constants[k]?0n:hi(row[j])),0n)));
  const noise=m.states.map((_,i)=>guard(m.disturbance.reduce((s,d,j)=>s+(quiet[j]?0n:hi(d[i])),0n)));
  const within=(x:bigint[])=>cover.map(row=>posDot(row,x));
  const rates=m.disturbance.map(d=>within(d.map(hi)));
  return {...b,constants,quiet,velocity:within(v),rates,injection:within(noise),
    forces:m.disturbance,moving:b.speeds.filter((_,i)=>!constants[i]),
    active:m.disturbance.filter((_,i)=>!quiet[i]),
    amplitude:v.map((x,j)=>guard(x+noise[j]))};
}
export type Prepared=ReturnType<typeof specialize>;

// Rows with no path to the observation need no contraction. Ascertain
// that omitted columns have exactly zero mass in every retained row.
function influential(row:bigint[],m:bigint[][]){
  const used=new Set(row.flatMap((x,i)=>x?[i]:[]));
  for(const i of used)for(let j=0;j<m.length;j++)if(m[i][j])used.add(j);
  return [...used];
}

// Beyond the last grid point H, every additional block in the integral
// of the absolute response is bounded by w |exp(H A)|^k for k >= 1.
// Sum 12 such blocks directly. If the infinity norm contracts, a geometric
// remainder also covers an arbitrary final fraction of a block.
export function tail(p:Prepared,w:bigint[]){
  const ids=influential(w,p.final);
  const mat=ids.map(i=>ids.map(j=>p.final[i][j]));
  const k=mat.reduce((s,row)=>max(s,row.reduce((t,v)=>t+v,0n)),0n);
  const detail={dimension:ids.length,contractionUpper:exact(k)};
  if(ids.every(i=>!p.amplitude[i]))return {detail,bound:0n};
  if(k>=unit)return {detail,bound:null};
  const weights=ids.map(i=>w[i]);
  let x=ids.map(i=>p.amplitude[i]),bound=0n;
  for(let j=0;j<12;j++){
    x=mat.map(row=>posDot(row,x));
    bound=guard(bound+posDot(weights,x));
  }
  const rem=ceiling(x.reduce(max,0n)*k,unit-k);
  const mass=weights.reduce((s,t)=>s+t,0n);
  return {detail,bound:guard(bound+timesUp(mass,rem))};
}
