import {fail} from "../../format";
import {grid,type Grid,type Kernel} from "../grid";
import type {Study} from "../forecast";
import {elevation,shifts,type Shifts} from "./bernstein";

type Snapshot={band:number;values:Float64Array};
type Curve={step:number;coefficients:number[][];massError:number;error:number;mean:number;hit:number;bound:number};

export const degrees=[6,8,10,12] as const;
export const curveLimits={steps:32,single:144,bytes:48*1024*1024,work:1_600_000_000} as const;
type Profile={d:number;K:number;D:number;prob:Float64Array;truncation:number;g:Grid;kernels:Kernel[];
  fixed:number;work:number;bytes:number;within:boolean;stateLimit:number};

export function workload(r:Study,d:number,fixed=-1):Profile{
  const x=r.index,{states,model}=x;
  const periods=model.reviews;
  if(!degrees.some(v=>v===d))fail("Choose degree 6, 8, 10 or 12.");
  if(!Number.isInteger(fixed)||fixed< -1||fixed>=x.policies.length)fail("Choose a listed repair rule.");
  const g=grid(x),{weights}=g;
  const kernels=fixed<0?g.kernels:[g.kernels[fixed]];
  const rate=weights.mean;
  // Tight positive bound on the probability of discarded clock counts.
  let K=0,next=Math.exp(-rate),omitted=1;
  while(K<weights.prob.length){
    next*=rate/(K+1);
    if(rate<K+2){
      omitted=next/(1-rate/(K+2));
      if(omitted*periods<1e-9)break;
    }
    K++;
  }
  if(K>=weights.prob.length)fail("Shorten the review interval.");
  const D=d+K,prob=weights.prob.slice(0,K+1);
  const z=prob.reduce((a,b)=>a+b,0);
  for(let i=0;i<=K;i++)prob[i]/=z;
  // Count upper bounds in scalar multiply/add pairs, including inactive
  // states. Sum both the previous and newly produced interval bands.
  const moves=kernels.reduce((n,k)=>n+k.to.length,0);
  const cells=(K+1)*(K+2)/2;
  const bands=periods*(periods-1)/2;
  const sizes=periods+(d+1)*bands;
  const stateLimit=states*(periods*(d+1)+1);
  const work=periods===1?cells*(moves+states*2+3*(K+1)):cells*((moves+states*kernels.length)*sizes+
    states*(periods*(D+2)+2*(D+1)*(d+1)*bands))+
    states*(periods+bands)*2*(D+1)*(d+1);
  const bytes=periods===1?8*(3*states*(K+2)+3*(K+2)**2):8*(stateLimit*((2*kernels.length+1)*(K+2)+3)+
    states*periods*(D+1)+(cells+K+1)*(D+1)*(2*d+3)+periods**2*(d+1));
  const within=bytes<=curveLimits.bytes&&K<=(periods===1?curveLimits.single:curveLimits.steps)&&work<=curveLimits.work;
  return {d,K,D,prob,g,kernels,fixed,work,bytes,within,stateLimit,truncation:periods*omitted};
}

// A cell stores joint mass in coordinate 0 and then joint tail functions
// on each completed band. Split only at an actual review. During the
// interval a path retains its original priority through every jump.
type Block={a:Float64Array;b:Float64Array;k:Kernel};
function step(block:Block,n:number,collect:Float64Array,stride:number,down:Uint8Array,more:boolean){
  const {a,b,k}=block;
  const {p,from,to}=k;
  const width=down.length*stride;
  if(more)b.fill(0,0,width*(n+2));
  for(let c=0;c<=n;c++){
    for(let s=0;s<down.length;s++){
      const source=c*width+s*stride;
      if(!a[source])continue;
      const base=(c+down[s])*width;
      let dest=base+s*stride;
      for(let j=0;j<stride;j++)collect[dest+j]+=a[source+j];
      if(!more)continue;
      for(let h=from[s];h<from[s+1];h++){
        const q=p[h];
        if(!q)continue;
        dest=base+to[h]*stride;
        for(let j=0;j<stride;j++)b[dest+j]+=q*a[source+j];
      }
    }
  }
  block.a=b;block.b=a;
}

// H_j(y) = Pr(D > j+y, X=s), in units of one inspection interval.
// If the new interval spent X<=y down, read H_j(y-X). If X>y, read
// H_(j-1)(1+y-X). H_(-1) is mass. The shifted contribution to the
// next band uses the reflected order statistic. No time grid is sampled.
function integrate(collect:Float64Array,raw:Float64Array,n:number,weights:Shifts,profile:Profile,
  states:number,bands:number){
  const a=profile.d+1,b=profile.D+1,stride=1+bands*a,dest=1+(bands+1)*b;
  const prob=profile.prob[n];
  for(let m=0;m<=n+1;m++){
    const {low,high,above}=weights.all[n][m];
    for(let s=0;s<states;s++){
      const offset=(m*states+s)*stride;
      const mass=collect[offset];
      if(!mass)continue;
      const head=s*dest;
      raw[head]+=prob*mass;
      for(let l=0;l<b;l++)raw[head+1+l]+=mass*above[l];
      for(let band=0;band<bands;band++){
        const read=offset+1+band*a,write=head+1+band*b;
        if(!collect[read])continue;
        if(collect[read+a-1]===mass){
          for(let l=0;l<b;l++){
            raw[write+l]+=mass*(prob-above[l]);
            raw[write+b+l]+=mass*above[l];
          }
          continue;
        }
        let pos=0;
        for(let l=0;l<b;l++){
          let keep=0,spill=0;
          for(let i=0;i<a;i++,pos++){
            const v=collect[read+i];
            keep+=low[pos]*v;spill+=high[pos]*v;
          }
          raw[write+l]+=keep;
          raw[write+b+l]+=spill;
        }
      }
    }
  }
}

// For each end state use the maximum coefficient residual over all
// bands. Their sum bounds the joint error in a subsequent review, since
// averaging over transitions and shifts contracts this norm. Use the
// evaluated coefficients, including any clipping, for the certificate.
function compress(current:Snapshot,target:Float64Array,raw:Float64Array,profile:Profile,
  weights:Shifts,r:Study,previous:number){
  const {index:x}=r;
  const step=current.band+1;
  const a=profile.d+1,b=profile.D+1,dest=1+step*a,stride=1+step*b;
  let residual=0,total=0,volume=0;
  const coefficients=Array.from({length:step},()=>Array<number>(a).fill(0));
  for(let s=0;s<x.states;s++){
    const head=s*dest,input=s*stride,mass=raw[input];
    target[head]=mass;
    total+=mass;
    let error=0,upper=mass;
    for(let j=0;j<step;j++){
      const out=head+1+j*a,src=input+1+j*b;
      for(let i=0;i<a;i++){
        const row=weights.reduce[i];
        let value=0;
        if(!i)value=j?upper:raw[src];
        else if(i===a-1)value=raw[src+b-1];
        else for(let l=0;l<b;l++)value+=row[l]*raw[src+l];
        value=Math.min(upper,Math.max(0,value));
        target[out+i]=value;
        upper=value;
        coefficients[j][i]+=value;
        volume+=value;
      }
      for(let l=0;l<b;l++){
        const row=weights.up[l];
        let v=0;
        for(let i=0;i<a;i++)v+=row[i]*target[out+i];
        error=Math.max(error,Math.abs(v-raw[src+l]));
      }
    }
    residual+=error;
  }
  const mean=volume*x.dt*60/a;
  const massError=Math.abs(1-total);
  const error=previous+residual;
  const bound=error+step/x.model.reviews*profile.truncation;
  const hit=coefficients[0][0];
  if(!(massError<1e-8&&Number.isFinite(error)))fail("Could not balance outage probabilities.");
  return {step,coefficients,massError,error,mean,hit,bound};
}


// One review has no earlier curve to convolve. Accumulate only the count
// of down spacings, then mix the resulting binomial tails at a common
// degree. This also preserves the atom at a full-interval outage.
function oneReview(r:Study,profile:Profile,trace:Study["primary"]){
  const {states,down,initial,model}=r.index;
  const {K,prob,fixed,g}=profile;
  const k=g.kernels[fixed<0?r.stages[0].choices[initial]:fixed];
  const block={a:new Float64Array((K+2)*states),b:new Float64Array((K+2)*states),k};
  const collect=new Float64Array(block.a.length);
  const coefficients=Array<number>(K+1).fill(0);
  let mass=0;
  block.a[initial]=1;
  for(let n=0;n<=K;n++){
    collect.fill(0,0,(n+2)*states);
    step(block,n,collect,1,down,n!==K);
    let above=0;
    const u=elevation(n,K);
    for(let m=n+1;m>=0;m--){
      for(let s=0;s<states;s++)above+=collect[m*states+s];
      if(m)for(let j=0;j<=K;j++)coefficients[j]+=prob[n]*above*u[j][m-1];
    }
    mass+=prob[n]*above;
  }
  const span=model.hours*60;
  const massError=Math.abs(1-mass);
  const mean=span*coefficients.reduce((a,b)=>a+b,0)/(K+1);
  const hit=coefficients[0],bound=profile.truncation;
  const maxDifference=Math.max(Math.abs(mean-trace.final.minutes)/span,
    Math.abs(hit-(down[initial]?1:trace.final.first)));
  if(!(massError<1e-8&&maxDifference<=bound+1e-9))fail("The single-interval distribution disagrees with the forecast.");
  const final:Curve={step:1,coefficients:[coefficients],massError,error:0,mean,hit,bound};
  return {history:[final],final,method:"fabric1.outage.v1",rule:trace.id,intervalMinutes:span,degree:K,
    terms:K+1,states,spacingError:0,maxDifference,work:profile.work,bytes:profile.bytes,
    truncation:bound,bound,mean:trace.final.minutes};
}

export function distribution(r:Study,profile:Profile){
  if(!profile.within)fail("Reduce reviews, state count or curve degree. The outage calculation exceeds its work or memory limit.");
  const {index:x}=r;
  const {states,down,model}=x;
  const {d,K,D,prob,kernels,stateLimit,fixed}=profile;
  const trace=fixed<0?r.primary:r.fixed[fixed];
  if(model.reviews===1)return oneReview(r,profile,trace);
  const history:Curve[]=[];
  const weights=shifts(d,K,prob);
  const capacity=states*(1+(model.reviews-1)*(d+1))*(K+2);
  const raw=new Float64Array(states*(1+model.reviews*(D+1)));
  const collect=new Float64Array(capacity);
  const blocks=kernels.map(k=>({k,a:new Float64Array(capacity),b:new Float64Array(capacity)}));
  const current:Snapshot={band:0,values:new Float64Array(stateLimit)};
  current.values[x.initial]=1;
  let error=0,maxDifference=0;
  for(let t=0;t<model.reviews;t++){
    const stride=1+t*(d+1),size=states*stride;
    raw.fill(0,0,states*(1+(t+1)*(D+1)));
    for(const {a,k} of blocks){
      a.fill(0,0,size);
      for(let s=0;s<states;s++){
        if(fixed<0&&r.stages[t].choices[s]!==k.mode)continue;
        const i=s*stride;
        a.set(current.values.subarray(i,i+stride),i);
      }
    }
    for(let n=0;n<=K;n++){
      collect.fill(0,0,(n+2)*size);
      for(const row of blocks)step(row,n,collect,stride,down,n!==K);
      integrate(collect,raw,n,weights,profile,states,t);
    }
    const curve=compress(current,current.values,raw,profile,weights,r,error);
    error=curve.error;
    const independent=trace.clock[t+1];
    const balance=Math.max(Math.abs(curve.mean-independent.minutes)/((t+1)*x.dt*60),
      Math.abs(curve.hit-(down[x.initial]?1:independent.first)));
    if(!(balance<=curve.bound+1e-9))fail("Outage area or first interruption disagrees with the independent forecast.");
    maxDifference=Math.max(maxDifference,balance);
    history.push(curve);
    current.band++;
  }
  const last=history.at(-1)!;
  return {history,final:last,method:"fabric1.outage.v1",rule:trace.id,intervalMinutes:x.dt*60,degree:d,
    terms:K+1,states,spacingError:weights.deviation,maxDifference,work:profile.work,bytes:profile.bytes,
    truncation:profile.truncation,bound:last.bound,mean:trace.final.minutes};
}
export type Distribution=ReturnType<typeof distribution>;
export type {Curve};
