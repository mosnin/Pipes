import type {Check,Row} from "@/domain/studio/invariance/solve";
import type {Q} from "@/domain/studio/invariance/fraction";
import {prettyUnit} from "@/domain/studio/evaluate";

export const number=(x:number)=>Number.isFinite(x)?String(Number(x.toPrecision(6))):"—";
export function fraction(q:Q,exact=false){
  if(exact||q.d===1n)return q.toString();
  const v=q.approx();
  const text=number(v);
  if(Math.abs(v)<1e14&&Math.abs(v)>1e-14&&text.length<11&&Number(text)===v)return text;
  return "≈"+text;
}
export const unit=(s:string)=>s==="1"?"":prettyUnit(s);
export function caption(r:Check,row:Row){
  const a=r.axes.find(a=>a.path===row.path)!;
  const scope=row.path.split(".").slice(-2,-1)[0];
  return (scope?scope+" / ":"")+a.name;
}
export const side=(r:Row)=>r.side==="upper"?"Upper":"Lower";
export const kind=(r:Row)=>r.kind==="initial"?"Start":r.kind==="output"?"Output":"Rate";
export const keyName=(r:Row)=>r.path+" "+r.kind+" "+r.side;
export const value=(q:Q,exact=false)=>fraction(q,exact);
