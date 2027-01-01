"use client";

import {Field} from "../controls";
import type {Plan} from "@/domain/studio/choice/grid";

export function NumberField({label,value,update,min,unknown,hint}:{
  label:string;value:number|null|undefined;update:(v:number)=>void;min?:number;unknown?:boolean;hint?:string;
}){
  return <Field label={label} type="number" value={value!=null&&Number.isFinite(value)?value:""}
    min={min} placeholder={unknown?"Unknown":undefined} help={hint} onChange={e=>update(e.currentTarget.valueAsNumber)}/>;
}
export function update<T>(list:T[],i:number,value:T){
  return list.map((v,j)=>i===j?value:v);
}

export function problem(p:Plan){return p.kind==="system"?p:p.problem;}
export function pages(items:string[]){return items.map((label,i)=>({label,value:String(i)}));}
