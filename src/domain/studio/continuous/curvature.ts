import {apply,ceiling,divide,dot,hi,min,multiply,norm,posDot,timesUp,unit,
  type Mat,type Vec} from "./algebra";
import type {Prepared} from "./prepare";

// The first estimate uses |h A| exp(dt |A|) |v|. A second estimate
// projects each Taylor coefficient onto v *before* taking absolute values.
// Repeated subsystems can cancel to many digits. Both estimates include
// a bound on every remainder over the full closed interval.
export function scaled(a:Mat,step:bigint,depth:number){
  if(!depth||norm(a)*step>2n*unit*unit)return [];
  return a.map(row=>row.map(t=>multiply(t,[step,step])));
}

export function bounds(p:Prepared,h1:Vec,h2:Vec){
  const one=h1.map(hi),two=h2.map(hi);
  const initial={
    velocity:posDot(one,p.velocity),
    injection:posDot(one,p.injection),
    rates:p.rates.map(v=>posDot(two,v))
  };
  if(!p.scaled.length)return initial;
  // For s in [0,dt], the jth coefficient in h A² exp(s A) is
  // h A² (dt A)^j / j!, times (s/dt)^j. Integrating it once bounds
  // h A exp(s A). The last term uses the integral Taylor remainder.
  let term=h2;
  const rows:Vec[]=[];
  for(let i=1;i<=p.depth;i++){
    rows.push(term);
    term=apply(p.scaled,term).map(t=>divide(t,BigInt(i)));
  }
  const last=term.map(hi),k=BigInt(rows.length+1);
  const direct=(xs:Mat)=>{
    let result=0n;
    for(const x of xs){
      result+=hi(dot(h1,x));
      for(let j=0;j<rows.length;j++)
        result+=ceiling(timesUp(p.step,hi(dot(rows[j],x))),BigInt(j+1));
    }
    return result;
  };
  const integrated=(v:bigint[])=>ceiling(timesUp(p.step,posDot(last,v)),k);
  const velocity=direct(p.moving)+integrated(p.velocity);
  const injection=direct(p.active)+integrated(p.injection);
  const rates=p.forces.map((v,j)=>p.quiet[j]?0n:min(initial.rates[j],
    rows.reduce((s,row)=>s+hi(dot(row,v)),posDot(last,p.rates[j]))));
  return {velocity:min(initial.velocity,velocity),injection:min(initial.injection,injection),rates};
}
