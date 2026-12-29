"use client";
import {useState,type ReactNode} from "react";
import {Action} from "@/components/cloud/ui";
import {number} from "../context";
import type {Sheet} from "./worker";

export const TITLES=["Base","Left","Right","Combined"];
export type Results=NonNullable<Sheet["outcome"]>;
export const short=(s?:string)=>s?s.slice(3,11):"Pending";
export const fmt=(v:number|null)=>v===null?"—":number(v);

export function Lanes({sheet:s}:{sheet:Sheet}){
  const {sources:d,outcome}=s;
  const item=(i:number,key:string|undefined)=><div className="rv-version" title={key}>
    <b>{TITLES[i]}</b><code>{short(key)}</code></div>;
  const fork=(back=false)=><svg className="rv-split" viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
    <path transform={back?"translate(100,0) scale(-1,1)":undefined}
      vectorEffect="non-scaling-stroke" d="M0 30 H20 C54 30 46 13 80 13 H100 M20 30 C54 30 46 47 80 47 H100"/>
  </svg>;
  return <div className="rv-lanes" role="group" aria-label="Contributing versions">
    {item(0,d.base)}{fork()}<div>{item(1,d.left)}{item(2,d.right)}</div>{fork(true)}{item(3,outcome?.target)}
  </div>;
}

export type MatrixRow={label:ReactNode;note?:ReactNode;cells:ReactNode[];flag?:boolean;key:string};
export function Matrix({rows,title}:{rows:MatrixRow[];title:string}){
  return <div className="rv-matrix" role="table" aria-label={title}>
    <div role="row" className="rv-columns"><span role="columnheader">{title}</span>
      {TITLES.map(t=><span key={t} role="columnheader">{t}</span>)}</div>
    {rows.map(r=><div role="row" key={r.key}>
      <div role="rowheader">{r.label}{r.note&&<small>{r.note}</small>}</div>
      {r.cells.map((cell,i)=><div key={TITLES[i]} role="cell" aria-label={TITLES[i]} data-flag={i===3&&r.flag||undefined}>
        <small aria-hidden="true">{TITLES[i]}</small>{cell}</div>)}
    </div>)}
  </div>;
}

export function Pages<T>({rows,show,unit="rows",count=12}:{rows:T[];show:(rows:T[],first:number)=>ReactNode;unit?:string;count?:number}){
  const [page,go]=useState(0);
  const n=rows.length;
  const first=Math.max(0,Math.min(page,Math.ceil(n/count)-1))*count;
  return <>
    {n>count&&<div className="rv-row rv-pages"><span>{first+1}–{Math.min(first+count,n)} of {n} {unit}</span>
      <div className="st-actions">
        <Action aria-label={"Previous "+unit} disabled={!first} onClick={()=>go(first/count-1)}>Previous</Action>
        <Action aria-label={"Next "+unit} disabled={first+count>=n} onClick={()=>go(first/count+1)}>Next</Action>
      </div>
    </div>}
    {show(rows.slice(first,first+count),first)}
  </>;
}
