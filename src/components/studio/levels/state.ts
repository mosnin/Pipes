"use client";

import {useMemo,useState} from "react";
import type {Assembly,Scope} from "@/domain/studio/assemble";
import {within} from "@/domain/studio/format";
import {indexLevels,maximum,resolveLevels,type Index,type Request,type View} from "@/domain/studio/levels/choose";

type Session={index:Index;view:View;focus:string};
export function useLevels(a:Assembly,s:Scope,initial:boolean){
  const index=useMemo(()=>indexLevels(a,s),[a,s]);
  const start=():Session=>({index,view:resolveLevels(index,{}),focus:""});
  const [saved,keep]=useState<Session|undefined>(()=>initial?start():undefined);
  const [issue,warn]=useState("");
  const active=saved?.index===index?saved:undefined;
  const view=active?.view;
  const cap=maximum(s);
  function apply(input:Partial<Request>,focus=active?.focus??""){
    try{
      const next=resolveLevels(index,input);
      keep({index,view:next,focus});
      warn("");
      return true;
    }catch(e){warn(e instanceof Error?e.message:"Review the map request.");return false;}
  }
  const choose=(patch:Partial<Request>)=>apply({...view?.request,...patch},patch.pin?"":active?.focus);
  function reset(){warn("");keep(start());}
  function close(){keep(undefined);warn("");}
  function locate(id:string){
    if(active)keep({...active,focus:active.focus===id?"":id});
  }
  function pin(id:string){
    if(!view)return;
    const request=view.request;
    const pin=[...request.pin.filter(v=>v!==id),id];
    const fold=request.fold.filter(v=>!within(id,v));
    // Raising the limit is explicit in the readout. Never drop an
    // existing pin to satisfy the next one.
    try{
      const {minimumCost}=resolveLevels(index,{...request,priority:"manual",pin,fold,budget:cap});
      return apply({...request,pin,fold,budget:Math.max(minimumCost,request.budget)},id);
    }catch(e){warn(e instanceof Error?e.message:"Remove a pin first.");}
  }
  function release(id:string){
    if(!view)return;
    const r=view.request;
    apply({...r,pin:r.pin.filter(p=>p!==id),fold:r.fold.filter(p=>p!==id)},"");
  }
  function fold(id:string){
    if(!view)return;
    const r=view.request;
    if(r.pin.some(p=>p!==id&&within(p,id))){
      warn("Release the pins below this branch before folding it.");
      return;
    }
    apply({...r,fold:[...r.fold.filter(p=>p!==id),id],pin:r.pin.filter(p=>p!==id)},id);
  }
  return {index,view,cap,issue,warn,focus:active?.focus??"",reset,close,choose,locate,pin,release,fold,
    restore:(next:View)=>{keep({index,view:next,focus:""});warn("");}};
}
export type Levels=ReturnType<typeof useLevels>;
