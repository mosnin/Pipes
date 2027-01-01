import {approximate} from "../contracts/format";
import type {Proof,Stable} from "@/domain/studio/propagation/record";

export const verdict={
  within:"Within limits",unrated:"No limits",breach:"Breach possible",open:"Unresolved",nondecaying:"Nondecaying",unproved:"Unproved"
};
export const tabs=["Response","Paths","Changes","Evidence"] as const;
export type Tab=typeof tabs[number];
export type Controls={p:Stable;id:number;pick:(i:number)=>void;exact:boolean;jump:(t:Tab)=>void};
export const num=approximate;
export function human(x:number,digits=5){
  if(!Number.isFinite(x))return "Out of range";
  if(!x)return "0";
  return String(Number(x.toPrecision(digits))).replace(/^-/,"−");
}
export function show(s:string|undefined,exact:boolean){
  if(s===undefined)return "—";
  return exact?s:human(num(s));
}
export function tag(p:Proof,i:number){
  const v=p.coordinates[i];
  return v.lag?v.name:v.owner||v.name;
}
export function position(p:Proof,i:number){
  const v=p.coordinates[i];
  return v.lag?[v.owner,v.name].filter(Boolean).join(" / "):v.path;
}
export function focus(p:Stable){
  return p.clock?.hit?.index??p.env.breached[0]??p.env.open[0]??p.env.upper.tied[0]??0;
}
export function initial(p:Stable){
  return p.options.map((o,i)=>({o,i})).filter(({o})=>o.actual&&!o.reason)
    .sort((a,b)=>num(a.o.actual!)-num(b.o.actual!))[0]?.i??0;
}
export const tone=(s:Proof["status"])=>s==="within"?"good":s==="unrated"?undefined:"warn";
