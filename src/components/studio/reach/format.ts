import type {Proof} from "@/domain/studio/reach/record";
import {human,num} from "../propagation/format";

export type Grid=Proof["grid"];
export type Row=Proof["states"][number];
export const status={
  within:"Within limits",breach:"Breach found",finite:"Finite horizon",open:"Unresolved",
  unrated:"No limit",invalid:"Invalid setting"
};
export const tone=(s:keyof typeof status)=>s==="within"?"good":s==="unrated"?undefined:"warn";
export function format(v?:string,exact=false){
  if(!v)return "—";
  if(exact)return v;
  const x=num(v);
  return x===0&&v!=="0"?"Below display range":Number.isFinite(x)?human(x,7):"Outside display range";
}
export function at(p:Proof,tick:number){
  // All steps are powers of two. Use decimal text even when the
  // grid is very fine. Rounding here can reverse two adjacent switches.
  const [a,b="1"]=p.step.split("/");
  const den=BigInt(b);
  const value=BigInt(a)*BigInt(tick);
  let remainder=value%den,answer=String(value/den);
  if(!remainder)return answer;
  answer+=".";
  while(remainder){
    remainder*=10n;
    answer+=String(remainder/den);
    remainder%=den;
  }
  return answer;
}
export const time=(p:Proof,t?:string)=>t?at(p,Math.round(num(t)/num(p.step))):"—";
export const verdict=(r:Row)=>r.changeRequired?"Needs a varying input":status[r.status];
export function explain(p:Proof){
  const r=p.states[p.grid.target],clock=" "+p.unit;
  if(r.status==="breach")return "All inputs stay within the limit through "+time(p,r.safeUntil)+clock+
    ". An allowed input can break it by "+time(p,r.hitBy)+clock+"."+
    (r.changeRequired?" Every constant input stays within the limit.":"");
  if(r.status==="within")return "All allowed inputs stay within this limit for all time.";
  if(r.status==="finite")return "The limit holds through "+at(p,p.grid.count)+clock+". The remaining response is unknown.";
  if(r.status==="open")return "The limit holds through "+time(p,r.safeUntil)+clock+". No breach was established. Try a finer or longer check.";
  return "Set a limit for this coordinate to test the response.";
}
export function bounds(r:Row,exact=false){
  return (r.peak?"All time":"Through horizon")+" · "+format(r.lower,exact)+" – "+format(r.peak??r.upper,exact);
}
