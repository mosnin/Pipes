"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import type {Book} from "@/domain/studio/format";
import type {HistoryInput} from "./context";
import {message} from "./context";
import {controlWorker,sendControl,type ControlWorker} from "./control-thread";
import type {Task} from "./control-worker";
import type * as Feedback from "./propagation/worker";
import type * as History from "./reach/worker";

type Lane<Query>={
  initial:(book:Book)=>Query;
  send:(query:Query)=>Task;
};
const feedback:Lane<Feedback.Query>={initial:book=>({book}),send:query=>({view:"propagation",query})};
const history:Lane<History.Query>={initial:book=>({book}),send:query=>({view:"histories",query})};

export function usePropagation(book:Book){return useLane<Feedback.Query,Feedback.Sheet>(book,feedback);}
export function useHistory(book:Book,input?:HistoryInput){
  const lane=useMemo<Lane<History.Query>>(()=>({
    ...history,initial:b=>({book:b,input})
  }),[input]);
  return useLane<History.Query,History.Sheet>(book,lane);
}

function useLane<Query extends Feedback.Query|History.Query,Sheet extends {book:Book}>(book:Book,lane:Lane<Query>){
  type Answer=Sheet|{issue:string};

  type View={source:Book;current?:Sheet;trial?:Sheet;title?:string;error?:string};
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
      sendControl(w,lane.send(query));
    }catch(e){bad(message(e));}
  },[book,stop,lane]);
  useEffect(()=>{
    let here=true;
    void Promise.resolve().then(()=>{if(here)void run(lane.initial(book));});
    return ()=>{here=false;stop();};
  },[book,run,stop,lane]);
  const {current,trial,title,error}:View=view.source===book?view:{source:book};
  const reset=()=>{cancel();show({source:book,current});};
  return {current,trial,title,error,busy,run,cancel,reset};
}
