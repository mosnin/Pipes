import {createStepper,type SimulationResult,type Stepper} from "@/domain/dynamics/simulate";
import type {Assembly,Goal} from "../assemble";
import {measure} from "../evaluate";
import {fail} from "../format";
import {program} from "./program";
import {type Caution,limits,Tape} from "./tape";

export type Derivative={path:string;value:number;slope:number;initial:number;signal:Float64Array};
export type Notice={kind:Caution;first:number;last:number;steps:number};
export type Gradient=ReturnType<typeof adjoint>;

/** Differentiate the actual discrete measurement. Extrema use the first
 * maximizing or minimizing sample, matching measure(). */
function weights(a:Assembly,run:SimulationResult,goal:Goal){
  const reading=measure(a,run,goal);
  const {times,dt}=run,values=run.series[goal.variable],start=times[0];
  const lo=goal.from===undefined?0:Math.ceil((goal.from-start)/dt-1e-8);
  const hi=goal.until===undefined?times.length-1:Math.floor((goal.until-start)/dt+1e-8);
  const w=new Float64Array(times.length);
  let ties=0;
  switch(goal.reading){
    case "end":w[hi]=1;break;
    case "change":w[lo]-=1;w[hi]+=1;break;
    case "maximum":case "minimum":{
      const at=times.indexOf(reading.at!);
      if(at<lo||at>hi)fail("Could not locate the measurement on this clock.");
      w[at]=1;
      for(let k=lo;k<=hi;k++)if(k!==at&&values[k]===reading.value)ties++;
      break;
    }
    case "integral":case "mean":{
      if(hi===lo){w[hi]=goal.reading==="mean"?1:0;break;}
      const h=goal.reading==="mean"?dt/(times[hi]-times[lo]):dt;
      w.fill(h,lo,hi+1);w[lo]*=.5;w[hi]*=.5;
      break;
    }
  }
  return {w,reading,ties};
}

/** Visible stock values already live in the forward run. Only a system
 * with hidden delay stocks needs an additional pass to record them. */
function checkpoints(s:Stepper,run:SimulationResult,n:number){
  const count=run.times.length;
  const stock=s.stocks.map(id=>run.series[id]);
  const hidden=n-stock.length;
  const memory=new Float64Array(hidden*count);
  if(hidden){
    let state=s.initial;
    for(let k=0;k<count;k++){
      for(let i=0;i<hidden;i++)memory[k*hidden+i]=state.stocks[i+stock.length];
      if(k+1<count)state=s.step(state).next;
    }
  }
  return (i:number,k:number)=>i<stock.length?stock[i][k]:memory[k*hidden+i-stock.length];
}

function total(values:Float64Array,base:number){
  let sum=base,carry=0;
  for(const v of values){
    const x=v-carry,next=sum+x;
    carry=(next-sum)-x;
    sum=next;
  }
  if(!Number.isFinite(sum))fail("The slope over the whole horizon is not finite.");
  return sum;
}

/** One scalar measurement, all adjustable inputs. No live observations,
 * hybrid action scripts or externally perturbed trajectories are accepted.
 * The caller must supply the nominal run for this exact assembly. */
export function adjoint(a:Assembly,run:SimulationResult,goal:Goal){
  const {times,dt}=run;
  const {stepper:s}=createStepper(a.root.graph,{dt,sampledForcing:a.book.sampledForcing});
  if(!s||!run.ok||times.length<2||times[0]!==s.start||s.method!==run.method)
    fail("Run the unmodified system before checking its sensitivity.");
  const c=s.compiled;
  const t=new Tape(),p=program(t,c,dt,a.book.sampledForcing);
  if(p.size!==s.initial.stocks.length||p.pipes.length!==s.initial.pipes.length)fail("The solver state changed.");
  const cells=(p.size-c.stocks.length+p.pipes.length+p.constants.length)*times.length;
  if(cells>limits.history)fail("The sensitivity history is too large. Use fewer intervals or a smaller system.");
  const {w,reading,ties}=weights(a,run,goal);
  const saved=checkpoints(s,run,p.size);
  const values=p.variables.map(id=>run.series[id]);
  const deliveries=p.delays.map(d=>run.delayed[d.edgeId]);
  const transport=p.pipes.map(()=>new Float64Array(times.length));
  const paths=p.constants.map(([path,value])=>({path,value,signal:new Float64Array(times.length)}));
  const score=p.address(goal.variable);
  const notices=new Map<Caution,Notice>();
  let replayed=0,maxDifference=0;
  let tick=times.length-1;
  function caution(kind:Caution){
    const previous=notices.get(kind);
    if(!previous)notices.set(kind,{kind,first:tick,last:tick,steps:1});
    else if(previous.first!==tick){previous.first=tick;previous.steps++;}
  }
  function compare(a:number,b:number){
    const gap=Math.abs(a-b)/Math.max(1,Math.abs(a),Math.abs(b));
    if(!(gap<=1e-10))fail("Forward replay disagrees at step "+tick+". No slopes were returned.");
    replayed++;
    maxDifference=Math.max(gap,maxDifference);
  }
  let carry=new Float64Array(p.size);
  for(let k=times.length-1;k>=0;k--){
    tick=k;
    t.clear();
    const params=p.parameters();
    const state=Array.from({length:p.size},(_,i)=>t.input(saved(i,k)));
    const used:{slot:number;pipe:number;at:number}[]=[];
    // The opening observation reads the previous history. Later RK
    // stages can read the accepted opening input of this interval. A
    // transport tap can send credit directly to an earlier interval.
    function tap(pipe:number,time:number,current?:number[]){
      const d=p.pipes[pipe],target=time-d.time;
      const limit=current?k:Math.max(0,k-1);
      function sample(at:number){
        if(current&&k&&at===k)return current[d.source];
        const value=at?values[d.source][at]:s!.initial.pipes[pipe][0][1];
        const slot=t.input(value);
        used.push({slot,pipe,at});
        return slot;
      }
      if(target<=times[0]||limit===0)return sample(0);
      if(target>=times[limit])return sample(limit);
      let low=0,high=limit;
      while(low+1<high){
        const mid=(low+high)>>>1;
        if(times[mid]<=target)low=mid;else high=mid;
      }
      const x=sample(low),y=sample(high),h=times[high]-times[low],u=target-times[low];
      return t.link(t.v[x]+(t.v[y]-t.v[x])*u/h,x,1-u/h,y,u/h);
    }

    const slots=p.observe(params,state,times[k],k,i=>tap(i,times[k]));
    for(let i=0;i<values.length;i++)compare(t.v[slots[i]],values[i][k]);
    for(const [i,d] of p.delays.entries())compare(t.v[slots[d.index]],deliveries[i][k]);
    t.seed(slots[score],w[k]);
    if(k)for(const d of p.pipes)t.seed(slots[d.source],transport[d.pipe][k]);
    if(k+1<times.length){
      const next=p.interval(params,state,k,slots,(i,time)=>tap(i,time,slots));
      for(let i=0;i<next.length;i++){
        compare(t.v[next[i]],saved(i,k+1));
        t.seed(next[i],carry[i]);
      }
    }
    t.reverse(caution);
    for(const {slot,pipe,at} of used)transport[pipe][at]+=t.adj[slot];
    for(const [i,param] of params.entries())paths[i].signal[k]=t.adj[param];
    carry=Float64Array.from(state,i=>t.adj[i]);
  }
  // Initial stock equations and equilibrium passes are a separate
  // contribution. They must not be counted as an input at time zero.
  tick=-1;
  t.clear();
  const params=p.parameters();
  const init=p.initial(params);
  for(const [i,x] of init.x.entries()){
    compare(t.v[x],saved(i,0));
    t.seed(x,carry[i]);
  }
  for(const [i,x] of init.history.entries()){
    compare(t.v[x],s.initial.pipes[i][0][1]);
    t.seed(x,transport[i][0]);
  }
  if(init.passes&&init.moved>=1e-12)caution("settling");
  t.reverse(caution);
  const derivatives:Derivative[]=paths.flatMap((row,i)=>{
    if(!a.controls.has(row.path))return [];
    const initial=t.adj[params[i]];
    return [{...row,initial,slope:total(row.signal,initial)}];
  });
  return {reading,dt,ties,derivatives,notices:Array.from(notices.values()),audit:{
    replayed,maxDifference,history:cells,operations:t.operations,peakSlots:t.maxLocal,passes:init.passes
  }};
}
