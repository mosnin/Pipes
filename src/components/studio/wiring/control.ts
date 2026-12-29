import {useCallback,useEffect,useRef,useState} from "react";
import {controlWorker,sendControl,type ControlWorker} from "../control-thread";
import {message} from "../context";
import type {Answer,Query,Sheet} from "./worker";

type View={current?:Sheet;trial?:Sheet;error?:string;busy?:string;progress?:string};
export function useSearch(initial?:Query){
  const [view,set]=useState<View>({});
  const token=useRef(0),worker=useRef<ControlWorker<Answer>|undefined>(undefined);
  const stop=useCallback(()=>{
    ++token.current;
    worker.current?.terminate();
    worker.current=undefined;
  },[]);
  function cancel(){
    stop();
    set(old=>({...old,busy:undefined,progress:undefined}));
  }
  function clear(){
    stop();
    set(old=>({current:old.current}));
  }
  const search=useCallback(async(q:Query|(()=>Promise<Query>),title="Testing layouts")=>{
    stop();
    const key=token.current;
    const here=()=>token.current===key;
    const error=(text:string)=>{
      if(!here())return;
      stop();set(old=>({current:old.current,error:text}));
    };
    set(old=>({current:old.current,busy:title}));
    try{
      const query=typeof q==="function"?await q():q;
      if(!here())return;
      const w=controlWorker<Answer>();
      worker.current=w;w.onerror=error;
      w.onmessage=({data})=>{
        if(!here())return;
        if("issue" in data)return error(data.issue);
        if("done" in data){
          set(old=>({...old,progress:data.done+" / "+data.total}));
          return;
        }
        stop();
        if("text" in query||"check" in query)set(old=>({current:old.current,trial:data}));
        else set({current:data});
      };
      sendControl(w,{view:"wiring",query});
    }catch(e){error(message(e));}
  },[stop]);
  useEffect(()=>{
    let active=true;
    if(initial)void Promise.resolve().then(()=>{if(active)void search(initial);});
    return ()=>{active=false;stop();};
  },[initial,search,stop]);
  return {...view,search,cancel,clear};
}
