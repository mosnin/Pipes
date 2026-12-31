import {
  apply,ceiling,dot,endpoints,guard,hi,lo,max,min,minus,plus,posDot,sign,timesUp,
  type Band,type Direction,type Vec
} from "./algebra";
import {bounds} from "./curvature";
import {Headroom} from "./scale";
import {conflicts,display,down,limits,up,type Bounds} from "./output";
import type {Model} from "./model";
import type {Prepared} from "./prepare";

export type Probe=Model["probes"][number];

// A dot product with each *shared* generator, before taking absolute
// values. For an endpoint one sign assignment realizes the inner bound.
function heldPart(q:Probe,p:Prepared,d:Direction){
  const y=q.local.map((v,k)=>p.constants[k]??plus(v,plus(dot(d.value,p.init[k]),dot(d.integral,p.held[k]))));
  const mid=y[0],rest=y.slice(1);
  const radius=rest.reduce((s,x)=>s+hi(x),0n);
  const attained=rest.reduce((s,x)=>s+lo(x),0n);
  return {mid,signs:rest.map(sign),
    low:guard(mid[0]-radius),high:guard(mid[1]+radius),
    minimum:guard(mid[1]-attained),maximum:guard(mid[0]+attained)};
}
type Held=ReturnType<typeof heldPart>;
function sample(h:Held,i:number,taken:bigint,total:bigint){
  return {i,low:guard(h.low-total),high:guard(h.high+total),
    minimum:guard(h.minimum-taken),maximum:guard(h.maximum+taken),signs:h.signs};
}
export type Sample=ReturnType<typeof sample>;

function point(s:Sample,b:Bounds){
  return {i:s.i,...display([s.low,s.high]),minimum:up(s.minimum),maximum:down(s.maximum),
    possible:conflicts(b,s.low,s.high),outside:conflicts(b,s.minimum,s.maximum)};
}

function trapezoid(step:bigint,x:Band,y:Band,bend:bigint){
  return timesUp(step,ceiling(hi(x)+hi(y),2n)+bend);
}

// Over one lag interval integrate |h(s) D|. A constant sign is optimal
// when the whole chord stays on one side even with its interpolation
// error. Otherwise the triangle inequality supplies an upper bound and
// one constant signed input supplies an attainable lower bound.
function forcing(before:Direction,after:Direction,channels:Vec[],p:Prepared,limits:bigint[]){
  const diff=before.integral.map((x,i)=>minus(after.integral[i],x));
  let taken=0n,total=0n;
  const signs=channels.map((channel,j)=>{
    if(p.quiet[j])return 0;
    const x=dot(before.value,channel),y=dot(after.value,channel);
    const integral=dot(diff,channel);
    const bend=timesUp(p.factor,limits[j]);
    const same=(x[0]>=bend&&y[0]>=bend)||(x[1]<=-bend&&y[1]<=-bend);
    const chord=trapezoid(p.step,x,y,bend);
    total+=same?min(chord,hi(integral)):chord;
    taken+=lo(integral);
    return sign(integral);
  });
  return {taken:guard(taken),total:guard(total),signs};
}

export function sweep(m:Model,p:Prepared,q:Probe){
  const limitsHere=limits(q.target);
  const reserve=new Headroom(limitsHere);
  const dirs=endpoints(q.row,p.powers),points=[],cells=[],samples:Sample[]=[],switches:number[][]=[];
  let a=heldPart(q,p,dirs[0]),left=sample(a,0,0n,0n),taken=0n,total=0n;
  let low=left.low,high=left.high,minimum=left,maximum=left;
  const w=m.states.map(()=>0n);
  points.push(point(left,limitsHere));
  samples.push(left);
  reserve.endpoint(0,a,0n);
  for(let i=0;i<m.plan.intervals;i++){
    const d=dirs[i],e=dirs[i+1];
    const first=apply(p.at,d.value),second=apply(p.at,first),h2=second.map(hi);
    const curvature=bounds(p,first,second);
    const f=forcing(d,e,m.disturbance,p,curvature.rates);
    const previous=total;
    switches.push(f.signs);
    taken=guard(taken+f.taken);
    total=guard(total+f.total);
    const b=heldPart(q,p,e),right=sample(b,i+1,taken,total);
    // Interpolate each trajectory under fixed starts/loads. The maximum
    // chord error is dt²/8 times a bound on its second derivative.
    const fixed=timesUp(p.factor,curvature.velocity);
    // N(t) = integral_0^t sum |h(s) D_j| ds is nondecreasing. Its first
    // derivative is Lipschitz, even when a channel changes sign. Use
    // both properties and take the tighter enclosure for each side.
    const bend=timesUp(p.factor,curvature.injection);
    reserve.cell(i,a,b,previous,total,fixed,bend);
    reserve.endpoint(i+1,b,taken);
    const lower=guard(max(min(a.low,b.low)-total,min(left.low,right.low)-bend)-fixed);
    const upper=guard(min(max(a.high,b.high)+total,max(left.high,right.high)+bend)+fixed);
    cells.push({i,...display([lower,upper]),possible:conflicts(limitsHere,lower,upper),
      fixedError:up(fixed),forcingError:up(bend),rateInner:down(taken),rateOuter:up(total)});
    points.push(point(right,limitsHere));
    samples.push(right);
    low=min(low,lower);high=max(high,upper);
    if(right.minimum<minimum.minimum)minimum=right;
    if(right.maximum>maximum.maximum)maximum=right;
    for(let j=0;j<w.length;j++){
      const bend=timesUp(p.factor,posDot(h2,p.cover[j]));
      w[j]=guard(w[j]+trapezoid(p.step,d.value[j],e.value[j],bend));
    }
    a=b;left=right;
  }
  return {reserve:reserve.report(),limitsHere,low,high,minimum,maximum,points,samples,cells,switches,weights:w,last:left};
}
export type Sweep=ReturnType<typeof sweep>;
