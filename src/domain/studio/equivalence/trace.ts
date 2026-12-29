import {fail,ModelError} from "../format";
import {decimal,one,type Q} from "../invariance/fraction";
import {enclose,flow,Meter,mid,minus,mul,nil,one as impulse,plus,unit,type Box,type Matrix} from "../switching/interval";
import type {Model} from "./model";
import {path,type Sheet} from "./span";

const bound=(x:Box)=>({lo:String(x.lo),hi:String(x.hi),mid:mid(x)});
const step=(m:Matrix,v:Box[])=>m.map(row=>row.reduce((sum,x,j)=>plus(sum,mul(x,v[j])),nil));
const unitAt=(n:number,i:number)=>Array.from({length:n},(_,j)=>i===j?impulse:nil);

function probe(m:Model,i:number,j:number,route:number[],times:Q[],work:Meter,firstChange:number){
  const source=m.problem.sources[i],sensor=m.problem.readings[j];
  let a=unitAt(m.left.length,source.left),b=unitAt(m.right.length,source.right);
  let elapsed=0;
  // The two outward enclosures can have different midpoints even when
  // their values are provably identical. Intersect only at depths the
  // exact comparison closed. Never round an unproved difference away.
  const read=(changes:number)=>{
    const left=a[sensor.left],right=b[sensor.right];
    if(changes>=firstChange)return {left,right,gap:minus(right,left)};
    const common={
      lo:left.lo>right.lo?left.lo:right.lo,
      hi:left.hi<right.hi?left.hi:right.hi
    };
    if(common.lo>common.hi)fail("The response proof and timed enclosures disagree.");
    return {left:common,right:common,gap:nil};
  };
  const value=(changes:number)=>{
    const {left,right,gap}=read(changes);
    return {elapsed,left:mid(left),right:mid(right),gap:mid(gap),
      unresolved:gap.lo<=0n&&gap.hi>=0n&&gap.lo!==gap.hi};
  };
  const samples=[value(0)];
  const steps=Math.max(1,Math.floor(160/route.length));
  const visits=route.map((id,s)=>{
    const mode=m.modes[id],t=times[s];
    if(!t.n||t.n<0n||t.cmp(mode.minimum)<0)
      fail("Use positive durations at least as long as each minimum hold.");
    const dt=t.over(decimal(steps));
    const l=flow(enclose(mode.left),dt,work),r=flow(enclose(mode.right),dt,work);
    const start=elapsed;
    work.add(steps*(l.length**2+r.length**2));
    for(let k=1;k<=steps;k++){
      a=step(l,a);
      b=step(r,b);
      elapsed=start+t.approx()*k/steps;
      samples.push(value(s));
    }
    return {mode:id,duration:String(t),start,end:elapsed};
  });
  const {left,right,gap}=read(route.length-1);
  return {visits,samples,denominator:String(unit),left:bound(left),right:bound(right),gap:bound(gap),
    separated:gap.hi<0n||gap.lo>0n};
}
export type Trace=ReturnType<typeof probe>;
export type Timed={trace:Trace;issue?:never}|{trace?:never;issue:string};

// The exact comparison does not rely on time samples. A separate enclosure
// checks a concrete trace. Failure to isolate a gap is not an agreement.
export function observe(m:Model,sheets:Sheet[],i:number,j:number,custom?:number[]):Timed{
  const s=sheets[i],cell=s?.results[j];
  if(!cell)fail("Choose a disturbance and a reading in the comparison.");
  const route=cell.first===null?[0]:path(s.rows,cell.first).map(v=>v.mode);
  if(route.length>32)return {issue:"This derivative path exceeds 32 timed visits. Use the exact witness."};
  const meter=new Meter();
  const firstChange=cell.first===null?Infinity:s.rows[cell.first].changes;
  if(custom){
    if(custom.length!==route.length||custom.some(t=>!Number.isFinite(t)||t<=0||t>1e6))
      fail("Supply one positive duration up to one million per visit.");
    return {trace:probe(m,i,j,route,custom.map(decimal),meter,firstChange)};
  }
  const base=route.map(id=>m.modes[id].minimum.n?m.modes[id].minimum:one);
  let fallback:Trace|undefined,issue="";
  for(const times of [base,base.map((v,k)=>v.times(decimal(1+(k+1)/16))),base.map(v=>v.times(decimal(1.5)))]){
    try{
      const trace=probe(m,i,j,route,times,meter,firstChange);
      if(cell.first===null||trace.separated)return {trace};
      fallback??=trace;
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      issue=e.message;
      break;
    }
  }
  return fallback?{trace:fallback}:{issue};
}
