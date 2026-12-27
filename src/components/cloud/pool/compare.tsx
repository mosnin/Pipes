"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action,Notice} from "../ui";
import {useAction,useCloud} from "../data";
import {materialize,type Solution} from "@/domain/cloud/reservations/solve";
import {requestFor,reservation} from "@/domain/cloud/reservations/draft";
import type {Cell} from "@/domain/cloud/reservations/local";
import {CalendarChart,fmt} from "./chart";

type Props={prior?:number;result:Solution;cells:Cell[];names:string[];version:string;edit:boolean;open:(id:string)=>void};

export function Choices({result:r,cells,names,version,edit,open,prior}:Props){
  const {input,meter,points,original}=r;
  const [index,choose]=useState(prior!==undefined&&points[prior]?prior:r.preferred);
  const [view,select]=useState<"before"|"now">("now");
  const selected=points[index];
  const [message,note]=useState("");
  const [all,expand]=useState(false);
  const {go}=useCloud();
  const {submit,busy,error,clear}=useAction();
  const before=materialize(r,original);
  if(!selected)return <>
    <Notice>Search stopped after {fmt(meter.checked)} combinations. Tighten the start windows or split the pool.
      The original calendar is shown. No minimum or draft is available.</Notice>
    <CalendarChart {...{input,cells,names,open}} book={before}/>
  </>;
  const book=materialize(r,selected);
  const save=async()=>{
    clear();note("");
    try{
      const request=requestFor(await reservation(version,r,index));
      const v=await submit("reserve",{request});
      if(v)go("/systems?version="+v.id+"&view=pool");
    }catch(e){note(e instanceof Error?e.message:"Check the input and try again.");}
  };
  return <>
    <div className="pl-facts" aria-label="Calendar comparison">
      <div><small>Peak demand</small><strong>{fmt(before.peak)} → {fmt(book.peak)}</strong></div>
      <div><small>Joint orders</small><strong>{fmt(book.orders)} <span>/ {fmt(before.orders)}</span></strong></div>
      <div><small>Last slot</small><strong>{book.end}</strong></div>
      <div><small>Lowest peak</small><strong>{fmt(r.minimum!)}</strong></div>
    </div>
    {r.status==="short"&&<Notice>No independent plan fits. The lowest peak is {fmt(r.minimum!)} {input.unit}.
      Change the limit, the retained orders or the start windows.</Notice>}
    {points.length>1&&<section className="pl-alternatives" aria-label="Calendar options">
      <div className="pl-points">
        {points.map((p,i)=>{
          if(!all&&i>5&&i!==index&&i!==r.preferred)return null;
          const over=p.peak>input.capacity;
          const label=fmt(p.peak)+" "+input.unit+" · "+p.end+" slots · "+fmt(p.count.toString())+" orders";
          return <SurfaceButton key={i} type="button" surface="poolChoice" disabled={!!busy} aria-pressed={index===i}
            title={label} aria-label={label} onClick={()=>{choose(i);select("now");clear();note("");}}>
            <strong data-over={over}>{fmt(p.peak)} {input.unit}</strong>
            <small>{p.end} slots · {fmt(p.count.toString())} orders</small>
          </SurfaceButton>;
        })}
        {points.length>6&&<Action onClick={()=>expand(!all)}>{all?"Show fewer":"All "+points.length}</Action>}
      </div>
    </section>}
    <CalendarChart key={index} {...{before,input,book,cells,names,open,view,select}}/>
    <div className="pl-tools pl-summary">
      <div><strong data-over={view==="now"&&!book.fits}>{view==="before"?"Original choices at earliest starts":book.fits?"Fits the shared limit":"Above the shared limit"}</strong>
        <small>{fmt(meter.checked)} combinations checked · {points.length} {points.length===1?"tradeoff":"tradeoffs"}</small></div>
      {edit&&view==="now"&&<Action primary disabled={!book.fits||!!busy} onClick={save}>Draft reserved system</Action>}
    </div>
    {(message||error)&&<Notice>{message||error}</Notice>}
  </>;
}
