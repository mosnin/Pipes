import {prettyUnit} from "@/domain/studio/evaluate";
import {number} from "../context";

export function n(v?:number){
  if(v && Math.abs(v)<1e-12)return v.toExponential(3);
  return number(v);
}
export function signed(v:number){return (v>0?"+":"")+n(v);}
export function qty(v?:number,unit?:string){
  return [n(v),prettyUnit(unit)].filter(Boolean).join(" ");
}
export function span(lo:number,hi:number,unit?:string){
  return (lo===hi?"":n(lo)+" – ")+qty(hi,unit);
}
