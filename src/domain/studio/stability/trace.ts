import {compile} from "@/domain/dynamics/compile";
import {finiteDynamics} from "@/domain/dynamics/simulate";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import type {Analysis} from "./solve";

export type Pulse={input:string;amplitude:number};
export type Disturbance={pulses:Pulse[];duration:number};
export const defaultShock=(a:Assembly,r:Analysis):Disturbance=>({
  pulses:[{input:r.coordinates[r.ids[0]].path,amplitude:1}],duration:a.book.time.stop-a.book.time.start
});

// An affine model obeys f(x+d)-f(x)=A d even away from equilibrium.
// Cross-check every column with the actual simulator, including lag memory.
export function confirm(a:Assembly,r:Pick<Analysis,"coordinates"|"matrix"|"offset"> & {plan:Pick<Analysis["plan"],"settings">}){
  const {compiled:c}=compile(a.root.graph);
  if(!c)fail("Recheck the original equations.");
  const sim=finiteDynamics(c,{overrides:r.plan.settings,sampledForcing:a.book.sampledForcing},0);
  if(sim.point.length!==r.coordinates.length)fail("State dimensions disagree.");
  const origin=sim.point.map(()=>0);
  const base=sim.rates(origin);
  let residual=0;
  const compare=(value:number,ref:number)=>{
    const e=Math.abs(value-ref)/Math.max(1,Math.abs(ref));
    if(!Number.isFinite(e)||e>1e-7)fail("The simulation rates do not resolve the exact coefficients. Rescale the equations.");
    residual=Math.max(residual,e);
  };
  for(let i=0;i<base.length;i++)compare(base[i],r.offset[i].approx());
  for(const j of origin.keys()){
    const trial=origin.slice();
    trial[j]=1;
    const plus=sim.rates(trial);
    for(let i=0;i<base.length;i++)compare(plus[i]-base[i],r.matrix[i][j].approx());
  }
  return residual;
}

function integrate(matrix:number[][],start:number[],dt:number,steps:number){
  const sparse=matrix.map(r=>r.flatMap((v,j)=>v?[{v,j}]:[]));
  const rates=(y:number[])=>sparse.map(row=>{
    let sum=0;
    for(const {v,j} of row)sum+=v*y[j];
    return sum;
  });
  const plus=(y:number[],k:number[],h:number)=>y.map((v,j)=>v+h*k[j]);
  let y=start.slice();
  const points=[y];
  for(let i=0;i<steps;i++){
    const k1=rates(y);
    const k2=rates(plus(y,k1,dt/2));
    const k3=rates(plus(y,k2,dt/2));
    const k4=rates(plus(y,k3,dt));
    y=y.map((v,j)=>v+dt*(k1[j]+2*k2[j]+2*k3[j]+k4[j])/6);
    if(y.some(v=>!Number.isFinite(v)||Math.abs(v)>1e100))fail("The disturbance exceeds the plot range. Shorten the trace.");
    points.push(y);
  }
  return points;
}

export function replay(a:Assembly,r:Analysis,pulse=defaultShock(a,r)){
  const {duration,pulses}=pulse;
  if(!Number.isFinite(duration)||duration<1e-9||duration>1e9)
    fail("Choose a positive replay duration between 1e-9 and 1e9.");
  if(!pulses.length||pulses.length>16||new Set(pulses.map(p=>p.input)).size!==pulses.length)
    fail("Use one to sixteen distinct disturbance coordinates.");
  const start=r.ids.map(()=>0);
  for(const {input,amplitude} of pulses){
    const j=r.ids.findIndex(i=>r.coordinates[i].path===input);
    if(j<0||!Number.isFinite(amplitude)||Math.abs(amplitude)<1e-9||Math.abs(amplitude)>1e9)
      fail("Choose an active state and a nonzero disturbance of magnitude 1e-9 to 1e9.");
    start[j]=amplitude;
  }
  const residual=confirm(a,r);
  const m=r.ids.map(i=>r.ids.map(j=>r.matrix[i][j].approx()));
  const norm=Math.max(...m.map(row=>row.reduce((s,x)=>s+Math.abs(x),0)));
  const links=m.reduce((n,row)=>n+row.filter(Boolean).length,0);
  // Do not step through an unresolved fast mode. Retain a bounded set of
  // common plot times, regardless of the number of internal RK4 steps.
  const stride=Math.max(1,Math.ceil(duration*norm/(.2*240)));
  const steps=240*stride;
  if(steps>12000||steps*(links+m.length)*12>24_000_000)fail("Shorten the disturbance horizon to resolve the fastest feedback paths.");
  const dt=duration/steps;
  const coarse=integrate(m,start,dt,steps),fine=integrate(m,start,dt/2,steps*2);
  const series=r.ids.map((id,k)=>{
    let peak=0,tick=0,error=0;
    const values:number[]=[];
    for(let i=0;i<=steps;i++){
      const v=fine[2*i][k];
      if(Math.abs(v)>peak){peak=Math.abs(v);tick=2*i;}
      if(i<steps&&Math.abs(fine[2*i+1][k])>peak){peak=Math.abs(fine[2*i+1][k]);tick=2*i+1;}
      error=Math.max(error,Math.abs(v-coarse[i][k]));
      if(i%stride===0)values.push(v);
    }
    return {id,values,initial:start[k],last:values[240],peak,time:tick*dt/2,error,relative:error/Math.max(1e-12,peak)};
  });
  const gap=Math.max(...series.map(q=>q.relative));
  return {residual,steps,dt,series,pulse,gap,coarseWarning:gap>1e-3};
}
export type Trace=ReturnType<typeof replay>;
