"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action,Modes} from "../ui";
import type {Cell} from "@/domain/cloud/reservations/local";
import {lanes} from "@/domain/cloud/reservations/local";
import {gameOf} from "@/domain/cloud/turns";
import {checkCalendar,witness,type Calendar,type Pool} from "@/domain/cloud/reservations/solve";
import type {readPool} from "@/domain/cloud/reservations/measure";
import {poolObligations} from "@/domain/cloud/reservations/systems-pro";

export type Live=ReturnType<typeof readPool>;
export const fmt=(n:string|number)=>typeof n==="number"?n.toLocaleString("en-US"):BigInt(n).toLocaleString("en-US");
export function download(name:string,content:unknown){
  const link=document.createElement("a");
  const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:"application/json"}));
  link.href=url;link.download=name+".json";link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

type Props={cells:Cell[];names:string[];input:Pool;before?:Calendar;book:Calendar;live?:Live;open:(id:string)=>void;view?:"before"|"now";select?:(v:"before"|"now")=>void};

export function CalendarChart({cells,names,input,before,book,live,open,view,select}:Props){
  const [slot,focus]=useState<number>();
  const earlier=!!before&&view==="before";
  const shown=earlier?before:book;
  const current=slot&&slot<=shown.end?slot:shown.load.indexOf(shown.peak)+1;
  const {capacity,unit}=input;
  const excess=shown.load[current-1]-capacity;
  const high=Math.max(1,before?.peak??0,book.peak,capacity);
  const height=(n:number)=>n/high*100+"%";
  const now=live?.slots[current-1];
  const checks=checkCalendar(shown,capacity);
  const example=witness(cells,shown,current);
  return <div className="pl-chart">
    <div className="pl-tools">
      <strong>{live?"Demand from reports":"Demand by slot"}</strong>
      {before&&view&&select?<Modes label="Inspect calendar" choices={[["before","Before"],["now","Proposed"]]} value={view}
        onSelect={v=>{select(v);focus(undefined);}}/>:null}
      <span className="pl-limit">Limit {fmt(capacity)} {unit}</span>
      {live&&<span className="pl-legend"><span>Reported</span><span>Possible</span><span>Reserved</span></span>}
    </div>
    <div className="pl-strip" role="group" aria-label="Slot demand">
      <div className="pl-bars" style={{minWidth:shown.end*(high>999?86:41)}}>
        {shown.load.map((n,i)=>{
          const s=live?.slots[i],value=s?s.possible:n;
          const label="Slot "+(i+1)+" · "+fmt(n)+" "+unit;
          return <SurfaceButton type="button" key={i} aria-label={s?"Slot "+(i+1)+" · "+fmt(s.recorded)+" reported · "+fmt(s.possible)+" possible · "+fmt(n)+" reserved":label} aria-pressed={current===i+1}
            data-reports={!!s} data-over={n>capacity} surface="poolSlot" onClick={()=>focus(i+1)}>
            <b>{fmt(value)}</b>
            <span className="pl-band">
              <span className="pl-fence" style={{bottom:height(capacity)}}/>
              <span className="pl-reserve" style={{height:height(n)}}/>
              <span className="pl-possible" style={{height:height(value)}}/>
              {s&&<span className="pl-recorded" style={{height:height(s.recorded)}}/>}
            </span>
            <small>{i+1}</small>
          </SurfaceButton>;
        })}
      </div>
    </div>
    <div className="pl-issue" aria-live="polite">
      <strong>Slot {current}</strong>
      {now?<span>{fmt(now.recorded)} reported · {fmt(now.possible)} possible · {fmt(now.reserved)} reserved</span>:
        <span data-over={excess>0}>{fmt(shown.load[current-1])} {unit} · {excess>0?fmt(excess)+" over limit":
          excess===0?"At limit":fmt(-excess)+" available"}</span>}
    </div>
    <div className="pl-cell-list">
      <div className="pl-cell pl-key"><span>Sequence</span><span>Start</span><span>Orders</span>
        <span>{live?"Reports":"Peak example"}</span><span>{live?"Amount":"Demand"}</span></div>
      {shown.rows.map((r,i)=>{
        const row=example.find(w=>w.id===r.id);
        const amount=live?.entries[i].observed[current-r.start];
        const path=row&&lanes(gameOf(cells[i].table),row.order);
        return <SurfaceButton type="button" surface="poolCell" key={r.id} onClick={()=>open(r.id)}
          aria-label={(before?"Inspect source sequence ":"Inspect sequence ")+names[i]}>
          <strong>{names[i]}<small className="pl-mobile-start">Start {r.start}</small></strong><span>{r.start}</span>
          <span data-cut={r.source>r.orders.length}>{live?.entries[i].remaining??r.orders.length} / {live?r.orders.length:r.source}</span>
          <span className="pl-order">{live?live.entries[i].observed.map((v,k)=>
            <span data-current={k===current-r.start} key={k}>{v===null?"·":"✓"}</span>):
            path?path.map((x,k)=><span data-current={current===k+r.start} key={k}>{"ABCD"[x]}</span>):"Off"}</span>
          <span>{row?live?amount==null?"Open":fmt(amount):fmt(row.amount):"—"}</span>
        </SurfaceButton>;
      })}
    </div>
    <div className="pl-tools pl-foot">
      <small>{live?"Open means a report is missing. A check marks a recorded turn.":
        "Each example reaches the slot maximum for that sequence. Other slots can have different examples."}
        <span className="pl-check">Slot sums checked{checks.pion>0?" · "+checks.pion+" with Pion":""}
          {checks.typescript>0?" · "+checks.typescript+" with TypeScript":""}</span></small>
      <Action onClick={()=>download("pool-"+(earlier?"before":"calendar"),poolObligations(input,shown))}>Export for Systems Pro</Action>
    </div>
  </div>;
}
