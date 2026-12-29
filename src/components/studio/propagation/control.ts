"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {Book} from "@/domain/studio/format";
import {message} from "../context";
import {controlWorker,sendControl,type ControlWorker} from "../control-thread";
import type {Answer,Query,Sheet} from "./worker";

type View={source:Book;current?:Sheet;trial?:Sheet;title?:string;error?:string};
export function usePropagation(book:Book){
  const [view,show]=useState<View>({source:book});
  const [busy,mark]=useState(false);
  const ref=useRef<ControlWorker<Answer>|undefined>(undefined);
  const token=useRef(0);
  const stop=useCallback(()=>{
    token.current++;
    ref.current?.terminate();
    ref.current=undefined;
  },[]);
  const cancel=()=>{stop();mark(false);};
  const run=useCallback(async(q:Query|(()=>Promise<Query>),title?:string)=>{
    stop();
    const step=token.current;
    const base=(prev:View):View=>prev.source===book?prev:{source:book};
    const bad=(error:string)=>{
      if(token.current!==step)return;
      stop();mark(false);show(prev=>({...base(prev),error}));
    };
    mark(true);
    show(prev=>({...base(prev),error:undefined}));
    try{
      const query=typeof q==="function"?await q():q;
      if(token.current!==step)return;
      const w=controlWorker<Answer>();
      ref.current=w;w.onerror=bad;
      w.onmessage=({data})=>{
        if(token.current!==step)return;
        if("issue" in data){bad(data.issue);return;}
        stop();mark(false);
        show(prev=>title?{source:book,current:base(prev).current,trial:data,title}:{source:book,current:data});
      };
      sendControl(w,{view:"propagation",query});
    }catch(e){bad(message(e));}
  },[book,stop]);
  useEffect(()=>{
    let here=true;
    void Promise.resolve().then(()=>{if(here)void run({book});});
    return ()=>{here=false;stop();};
  },[book,run,stop]);
  const {current,trial,title,error}:View=view.source===book?view:{source:book};
  const reset=()=>{cancel();show({source:book,current});};
  return {current,trial,title,error,busy,run,cancel,reset};
}
export type Controller=ReturnType<typeof usePropagation>;
