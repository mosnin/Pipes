import type {Q} from "../invariance/fraction";
import {ceiling,lowerDiv,max,min,unit} from "./algebra";
import type {Bounds,Side} from "./output";

type Ratio={n:bigint;d:bigint};
type Limit={value:Ratio;side:Side;i:number};
type Fixed={low:bigint;high:bigint;minimum:bigint;maximum:bigint};
const negative={n:-1n,d:1n},infinite={n:1n,d:0n};
function compare(a:Ratio,b:Ratio){
  const diff=a.n*b.d-b.n*a.d;
  return diff<0n?-1:diff>0n?1:0;
}
function ratio(bound:Q,fixed:bigint,rate:bigint,lower:boolean){
  const gap=(lower?-1n:1n)*(bound.n*unit-fixed*bound.d);
  return gap<0n?negative:rate===0n?infinite:{n:gap,d:bound.d*rate};
}
// Display a lower bound rounded down and a failure threshold rounded up.
// Treat a missing limit independently from lack of a feasible starting point.
function text({n,d}:Ratio,down:boolean){
  if(n<0n||d===0n)return null;
  const t=(down?lowerDiv:ceiling)(n*10n**18n,d).toString().padStart(19,"0");
  const frac=t.slice(-18).replace(/0+$/,"");
  return t.slice(0,-18)+(frac?"."+frac:"");
}

// Scale all channels together by a nonnegative factor. The upper support
// bound is the lesser of two nondecreasing piecewise linear functions.
// Invert each one, choosing the larger proven safe threshold per cell.
// A constant-sign input for each lag cell gives a separate failure bound.
export class Headroom {
  private certified?:Limit;
  private failure?:Limit;
  constructor(private limits:Bounds){}
  endpoint(i:number,x:Fixed,taken:bigint){
    const take=(side:Side,value:Ratio)=>{
      if(!this.failure||compare(value,this.failure.value)<0)this.failure={i,side,value};
    };
    if(this.limits.hi)take("high",ratio(this.limits.hi,x.maximum,taken,false));
    if(this.limits.lo)take("low",ratio(this.limits.lo,x.minimum,taken,true));
  }
  cell(i:number,a:Fixed,b:Fixed,left:bigint,right:bigint,fixed:bigint,bend:bigint){
    const test=(bound:Q,side:Side)=>{
      const lower=side==="low";
      const x=a[side]+(lower?-fixed:fixed),y=b[side]+(lower?-fixed:fixed);
      const full=ratio(bound,(lower?min:max)(x,y),right,lower);
      const first=ratio(bound,x,left+bend,lower),last=ratio(bound,y,right+bend,lower);
      const chord=compare(first,last)<=0?first:last;
      const value=compare(chord,full)>0?chord:full;
      if(!this.certified||compare(value,this.certified.value)<0)this.certified={i,side,value};
    };
    if(this.limits.hi)test(this.limits.hi,"high");
    if(this.limits.lo)test(this.limits.lo,"low");
  }
  report(){
    const lower=this.certified!,upper=this.failure!;
    const unrestricted=lower.value.d===0n;
    const failsAtZero=upper.value.n<0n;
    return {
      unrestricted,failsAtZero,safeThrough:text(lower.value,true),
      limitingCell:unrestricted?null:{i:lower.i,side:lower.side},
      failsAbove:failsAtZero?"0":text(upper.value,false),
      example:upper.value.d?{i:upper.i,side:upper.side}:null
    };
  }
}
