import {useCallback,useEffect,useRef,useState} from "react";
import type {Assembly} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import type {Report} from "@/domain/studio/scale/receipt";
import type {Request} from "@/domain/studio/scale/plan";
import {maxBytes} from "@/domain/studio/wiring/record";
import {message} from "../context";
import {controlWorker,sendControl,type ControlWorker} from "../control-thread";
import type {Answer,Check} from "./worker";

type Sheet={book:Book;report:Report};
type View={check?:Check;pending?:string;error?:string;current?:Sheet;trial?:Sheet};

export function useScale(a:Assembly,enabled:boolean){
  const [view,set]=useState<View>({});
  const token=useRef(0),worker=useRef<ControlWorker<Answer>|undefined>(undefined);
  const stop=useCallback(()=>{
    ++token.current;worker.current?.terminate();worker.current=undefined;
  },[]);
  const run=useCallback(async(request:Request={},file?:File,replay?:{sheet:Sheet;id:string})=>{
    stop();
    const id=token.current;
    function error(error:string){
      if(id!==token.current)return;
      stop();set(old=>({current:old.current,trial:old.trial,error}));
    }
    set(v=>({current:v.current,trial:v.trial,pending:replay?"Checking #"+replay.id:file?"Replaying file":"Testing distinct models"}));
    try{
      if(file&&file.size>maxBytes)throw Error("Choose a file up to 3 MiB.");
      const query=replay?{...replay.sheet,id:replay.id}:file?{text:await file.text()}:{book:a.book,request};
      if(id!==token.current)return;
      const w=controlWorker<Answer>();
      worker.current=w;w.onerror=error;
      w.onmessage=({data})=>{
        if(id!==token.current)return;
        if("issue" in data)return error(data.issue);
        if("done" in data){
          set(old=>({...old,pending:"Testing "+data.done+" / "+data.total}));return;
        }
        if("check" in data){
          stop();set(old=>({current:old.current,trial:old.trial,check:data.check}));return;
        }
        stop();set(old=>file?{current:old.current,trial:data}:{current:data});
      };
      sendControl(w,{view:"scale",query});
    }catch(e){error(message(e));}
  },[a,stop]);
  useEffect(()=>{
    let active=true;
    if(enabled)void Promise.resolve().then(()=>{if(active)void run();});
    return ()=>{active=false;stop();};
  },[enabled,run,stop]);
  function discard(){stop();set(old=>({current:old.current,trial:old.pending?old.trial:undefined}));}
  return {...view,discard,run};
}
