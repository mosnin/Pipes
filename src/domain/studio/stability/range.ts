import {stronglyConnected} from "@/domain/dynamics/compile";
import {fail} from "../format";
import {one,Q,zero} from "../invariance/fraction";
import {Budget,interpolate,isolate,primitive,times,type Z} from "./integer";
import {boundaryValue,integral,spectrum,total} from "./linear";

export function components(m:Q[][],ids:number[],slope?:Q[][]){
  const groups=stronglyConnected(ids.map(String),name=>{
    const j=Number(name);
    return ids.filter(i=>m[i][j].n||slope?.[i]?.[j].n).map(String);
  });
  return groups.map(r=>r.map(Number).sort((a,b)=>a-b)).sort((a,b)=>a[0]-b[0]);
}
export const sub=(matrix:Q[][],ids:number[])=>ids.map(i=>ids.map(j=>matrix[i][j]));

const degreeLimit=32;
// For M(t)=A+tB, each coefficient of the characteristic polynomial has
// degree at most the number of varying rows (also columns). The nth Hurwitz
// determinant has at most n times that degree. Its vanishing is necessary for
// a crossing, and incompatible with strict stability. Extra roots can occur
// for opposite off-axis pairs. We never call a root a transition by itself.
function factor(a:Q[][],b:Q[][],ids:number[],meter:Budget){
  const base=sub(a,ids),delta=sub(b,ids);
  const n=ids.length, rows=delta.filter(row=>row.some(x=>x.n)).length;
  const cols=ids.filter((_,j)=>delta.some(r=>r[j].n)).length;
  const degree=n*Math.min(rows,cols);
  if(degree>degreeLimit)fail("Too many setting-dependent rows in a feedback group. Narrow the component or check a single value.");
  const m=integral(base,delta);
  const samples:Z=[];
  for(let x=0;x<=degree;x++){
    const matrix=m.matrix.map((r,i)=>r.map((q,j)=>q+BigInt(x)*m.delta[i][j]));
    samples.push(boundaryValue(matrix,meter));
  }
  const coefficients=interpolate(samples);
  return {ids,degree,coefficients};
}

export function regions(m:Q[][],slope:Q[][],lower:Q,upper:Q,meter:Budget){
  if(lower.cmp(upper)>=0)fail("Choose a nonempty setting range.");
  const span=upper.minus(lower),half=new Q(1n,2n);
  const value=(t:Q)=>lower.plus(span.times(t));
  const base=m.map((r,i)=>r.map((q,j)=>q.plus(lower.times(slope[i][j]))));
  const delta=slope.map(r=>r.map(x=>x.times(span)));
  const ids=base.map((_,i)=>i);
  const parts=components(base,ids,delta);
  let p=[1n];
  const factors=parts.map(group=>{
    const {coefficients,degree}=factor(base,delta,group,meter);
    p=primitive(times(p,coefficients));
    if(p.length>degreeLimit+1)fail("Too many factors for a setting range. Check fewer groups or a fixed point.");
    return {ids:group,degree,coefficients:coefficients.map(String)};
  });
  const raw=isolate(p,meter).map(r=>({lo:new Q(r.lo,r.d),hi:new Q(r.hi,r.d)}));
  const roots=raw.map(r=>({lo:value(r.lo),hi:value(r.hi)}));
  const bands:{left:number;right:number;point:Q;growing:number;axis:number;decaying:number}[]=[];
  if(p.length)for(let j=0;j<=roots.length;j++){
    const l=j===0?zero:raw[j-1].hi,r=j===roots.length?one:raw[j].lo;
    if(l.cmp(r)>0)fail("Could not separate neighboring boundary values.");
    if(l.cmp(one)===0||r.cmp(zero)===0)continue;
    const t=l.plus(r).times(half);
    const matrix=base.map((row,i)=>row.map((x,k)=>x.plus(delta[i][k].times(t))));
    const count=total(parts.map(group=>spectrum(sub(matrix,group),meter)));
    if(count.axis)fail("An unresolved axis root interrupts the stability range.");
    bands.push({left:j-1,right:j,point:value(t),...count});
  }
  return {lower,upper,roots,bands,factors,polynomial:p.map(String),obstructed:!p.length};
}
export type Regions=ReturnType<typeof regions>;
