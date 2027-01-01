"use client";

import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowLeft, ArrowRight } from "@/components/ui/icon";
import type { Assembly } from "@/domain/studio/assemble";
import type { Explained } from "@/domain/studio/contributions/model";
import { number } from "../context";

export function signed(v:number) {
  return (v>0?"+":"")+format(v);
}
export function format(v:number) {
  return v!==0&&Math.abs(v)<1e-12?v.toExponential(3):number(v);
}
export function title(a:Assembly,path:string) {
  return a.scopes.get(path)?.name??a.variables.get(path)?.part.name??path;
}
export function active(r:Explained,index:number) {
  const mask=BigInt("0x"+r.cases[index].mask);
  return r.quote.changes.filter((_,i)=>!!(mask&(1n<<BigInt(i))));
}
export function label(r:Explained,i:number) {
  return !i?"Baseline":i===1?"Proposal":"Case "+i;
}
export type Row=Explained["result"]["rows"][number];
export type Pair=Explained["result"]["pairs"][number];
export type Inspect=(index:number)=>void;

export function Sample({r,at,open,tag}:{r:Explained;at:number;open:Inspect;tag?:string}){
  return <SurfaceButton surface="contributionLink" title={label(r,at)}
    aria-label={(tag??label(r,at))+" · Open case "+at} onClick={()=>open(at)}>
    <span>{tag??label(r,at)}{tag&&<small> · {at}</small>}</span>
    <strong>{format(r.cases[at].value)}</strong>
  </SurfaceButton>;
}

export function Pager({start,total,size,go}:{start:number;total:number;size:number;go:Inspect}) {
  if(total<=size)return null;
  return <div className="cc-flex cc-pager">
    <Action aria-label="Previous page" disabled={start===0} onClick={()=>go(Math.max(0,start-size))}><ArrowLeft/></Action>
    <small>{start+1}–{Math.min(total,start+size)} of {total}</small>
    <Action aria-label="Next page" disabled={start+size>=total} onClick={()=>go(start+size)}><ArrowRight/></Action>
  </div>;
}

export function Bar({value,scale,low,high}:{value:number;scale:[number,number];low?:number;high?:number}) {
  const [min,max]=scale,size=Math.max(-min,max)||1;
  const pos=(v:number)=>100*((v/size-min/size)/(max/size-min/size||1));
  const x=pos(value),b=pos(0);
  return <svg className="cc-bar" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden>
    <line x1={b} x2={b} y1="0" y2="28" stroke="var(--text-tertiary)" vectorEffect="non-scaling-stroke"/>
    {low!==undefined&&high!==undefined&&<>
      <path d={"M"+pos(low)+" 13 H"+pos(high)+" M"+pos(low)+" 9v8 M"+pos(high)+" 9v8"}
        stroke="var(--text-tertiary)" fill="none" vectorEffect="non-scaling-stroke"/>
    </>}
    <rect x={Math.min(b,x)} y="9" width={Math.abs(x-b)} height="8" fill={value<0?"var(--caution-text)":"var(--info-text)"}/>
  </svg>;
}
