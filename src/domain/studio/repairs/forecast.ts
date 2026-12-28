import {fail} from "../format";
import {indexModel,type Index} from "./model";
import {grid,control,type Grid,type Kernel,type Stages,type Weights} from "./grid";
import type {Assembly} from "../assemble";

function sum(v:Float64Array){let n=0;for(const x of v)n+=x;return n;}
function dot(p:Float64Array,v:Uint8Array){let n=0;for(let i=0;i<p.length;i++)if(v[i])n+=p[i];return n;}
const probability=(n:number)=>Math.min(1,Math.max(0,n));
const seed=(n:number,s:number)=>{const v=new Float64Array(n);v[s]=1;return v;};

// A rule is selected at the inspection boundary and is held between
// inspections. Split the distribution once, then propagate each part.
// Reapplying the minimizer to internal Poisson clock ticks would be
// a different information model.
function advance(x:Index,k:Kernel,w:Weights,p:Float64Array,unbroken:Float64Array,
  next:Float64Array,survive:Float64Array,choices?:Uint8Array){
  const {states,down}=x;
  const {from,to,exit}=k;
  const dwell=new Float64Array(states);
  let f=p.slice(),v=unbroken.slice();
  if(choices)for(let s=0;s<states;s++)if(choices[s]!==k.mode){f[s]=0;v[s]=0;}
  const selected=sum(f);
  let first=0,until=0;
  if(selected>0){
    let g=new Float64Array(states),u=new Float64Array(states);
    for(let n=0;n<w.prob.length;n++){
      const mass=w.prob[n],span=w.time[n];
      const more=n+1<w.prob.length;
      g.fill(0);u.fill(0);
      for(let s=0;s<states;s++){
        const a=f[s],b=v[s];
        if(!a&&!b)continue;
        next[s]+=a*mass;
        survive[s]+=b*mass;
        dwell[s]+=a*span;
        until+=b*span;
        if(!more)continue;
        for(let j=from[s];j<from[s+1];j++){
          const d=to[j],r=k.p[j];
          g[d]+=a*r;
          if(down[d]===down[s])u[d]+=b*r;
          // Accumulate the positive first-crossing flux directly. A
          // subtraction from one would erase very small outage risks.
          else first+=b*r*w.tail[n+1];
        }
      }
      const tmp=f;f=g;g=tmp;
      const tmp2=v;v=u;u=tmp2;
    }
  }
  const repairs=x.groups.map(()=>0),faults=x.groups.map(()=>0);
  let time=0,busy=0,waiting=0,losses=0,restores=0;
  for(let s=0;s<states;s++){
    const weight=dwell[s];
    if(!weight)continue;
    if(down[s]){time+=weight;restores+=weight*exit[s];}
    else losses+=weight*exit[s];
    const active=Math.min(x.failed[s],x.model.crews);
    busy+=weight*active;
    waiting+=weight*(x.failed[s]-active);
    const teams=x.dispatch(s,k.mode);
    for(let i=0;i<x.slots;i++){
      repairs[i]+=weight*x.groups[i].repairPerHour*teams[i];
      faults[i]+=weight*x.groups[i].failPerHour*(x.sizes[i]-x.counts[s][i]);
    }
  }
  return {time,busy,waiting,repairs,faults,losses,restores,first,until,selected,residual:Math.abs(sum(dwell)-x.dt*selected)};
}

export function trace(x:Index,g:Grid,stages:Stages,mode=-1){
  const {initial,states,model,down}=x;
  const adaptive=mode===-1;
  let p=seed(states,initial),alive=p.slice();
  let hours=0,busy=0,waiting=0,losses=0,restores=0,first=0,until=0,error=0;
  const repairs=x.groups.map(()=>0),faults=x.groups.map(()=>0);
  const mark=(step:number,rules:number[])=>({
    step,hour:step*x.dt,down:probability(dot(p,down)),minutes:hours*60,
    first:probability(first),busy,waiting,losses,restores,rules
  });
  const clock=[mark(0,[])];
  const populations=adaptive?[p]:[];
  for(let t=0;t<model.reviews;t++){
    const next=new Float64Array(states),survive=new Float64Array(states);
    const shares=x.policies.map(()=>0);
    for(const k of g.kernels){
      if(!adaptive&&mode!==k.mode)continue;
      const r=advance(x,k,g.weights,p,alive,next,survive,adaptive?stages[t].choices:undefined);
      hours+=r.time;busy+=r.busy;waiting+=r.waiting;
      losses+=r.losses;restores+=r.restores;first+=r.first;until+=r.until;
      shares[k.mode]=r.selected;
      error=Math.max(error,r.residual/x.dt);
      for(let i=0;i<x.slots;i++){repairs[i]+=r.repairs[i];faults[i]+=r.faults[i];}
    }
    p=next;alive=survive;
    if(adaptive)populations.push(p);
    const point=mark(t+1,shares);
    const balance=Math.abs(point.down-(down[initial]+losses-restores));
    error=Math.max(error,Math.abs(1-sum(p)),Math.abs(1-first-sum(alive)),balance);
    clock.push(point);
  }
  // Independently balance expected inventory for every group.
  for(let i=0;i<x.slots;i++){
    let now=0;
    for(let s=0;s<states;s++)now+=p[s]*x.counts[s][i];
    error=Math.max(error,Math.abs(now-(x.counts[initial][i]+faults[i]-repairs[i])));
  }
  if(adaptive)error=Math.max(error,Math.abs(hours-stages[0].value[initial])/model.hours);
  if(!(error<1e-7))fail("The forward and backward checks disagree. Use a shorter study.");
  const rule=x.policies[mode];
  return {id:rule?.id??"responsive",name:rule?.name??"After inspection",populations,clock,
    final:clock[model.reviews],untilMinutes:until*60,repairs,faults,error};
}

export function forecast(a:Assembly,path:string,request:unknown){
  const index=indexModel(a,path,request);
  const g=grid(index),stages=control(index,g);
  const primary=trace(index,g,stages);
  const fixed=index.policies.map((_,i)=>trace(index,g,stages,i));
  const best=fixed.reduce((p,q)=>q.final.minutes<p.final.minutes?q:p);
  const difference=best.final.minutes-primary.final.minutes;
  const {model}=index;
  if(difference< -1e-7*model.hours)fail("The fixed rule check disagrees. Shorten the study.");
  const truncation=model.reviews*g.weights.omitted;
  const resolution=60*model.hours*(2*truncation+1e-10);
  const classify=(n:number)=>model.limitMinutes===undefined?"unrated":
    Math.abs(model.limitMinutes-n)<=resolution?"close":n<model.limitMinutes?"within":"over";
  const error=Math.max(primary.error,...fixed.map(r=>r.error));
  return {index,stages,primary,fixed,best,roster:g.roster,minutesSaved:Math.max(0,difference),resolution,
    status:classify(primary.final.minutes),fixedStatus:classify(best.final.minutes),
    checks:{rate:g.nu,terms:g.weights.prob.length,work:g.work,mean:g.weights.mean,edges:g.edges,
      truncation,tailMinutes:60*model.hours*truncation,balanceError:error}};
}
export type Study=ReturnType<typeof forecast>;
export type Trace=ReturnType<typeof trace>;
