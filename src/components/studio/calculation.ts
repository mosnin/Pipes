// Local, pure calculations only. No payload leaves the caller until a fresh
// worker finishes evaluating its module. Retry startup, never an accepted job.
export const ready = "fabric1.compute.ready.v1";

export type Computation<T> = {
  onmessage?: (event:MessageEvent<T>)=>void;
  onerror?: (message:string)=>void;
  start: (initial:unknown)=>void;
  postMessage: (continuation:unknown)=>void;
  terminate: ()=>void;
};

export function calculation<T>(create:()=>Worker):Computation<T> {
  let active:Worker|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let attempts=0;
  let started=false,delivered=false,closed=false;
  let payload:unknown;
  const unavailable="The simulation worker could not load. Check the connection and try again.";
  const stopped="The calculation stopped. Check the settings and try again.";
  function release(){
    clearTimeout(timer);
    if(active){
      const old=active;
      active=undefined;
      old.onmessage=null;
      old.onmessageerror=null;
      old.onerror=null;
      old.terminate();
    }
  }
  function close(){
    closed=true;
    payload=undefined;
    release();
  }
  function fail(reason:string){
    if(closed)return;
    close();
    controller.onerror?.(reason);
  }
  function retry(){
    if(closed)return;
    if(delivered)return fail(stopped);
    release();
    if(attempts===2)return fail(unavailable);
    timer=setTimeout(boot,400);
  }
  function send(message:unknown){
    if(closed)return;
    if(!active||!delivered)throw Error("Wait for the initial calculation.");
    try{active.postMessage(message);}
    catch{fail("The browser could not pass this data to the simulation worker.");}
  }
  function boot(){
    if(closed)return;
    attempts++;
    let worker:Worker;
    try{worker=create();}
    catch{return retry();}
    active=worker;
    timer=setTimeout(()=>{if(worker===active&&!delivered)retry();},attempts===1?8000:12000);
    worker.onerror=e=>{
      if(worker!==active)return;
      e.preventDefault();
      retry();
    };
    worker.onmessageerror=()=>{
      if(worker===active)fail("The browser could not read the result. Try a smaller study.");
    };
    worker.onmessage=e=>{
      if(worker!==active)return;
      if(!delivered){
        if(e.data!==ready)return fail(unavailable);
        clearTimeout(timer);
        delivered=true;
        const initial=payload;
        payload=undefined;
        send(initial);
      }else if(e.data===ready){
        fail("The simulation worker restarted. Review the inputs before trying again.");
      }else controller.onmessage?.(e);
    };
  }
  const controller:Computation<T>={
    start(initial){
      if(started||closed)throw Error("Start a new calculation for another job.");
      started=true;
      // The caller holds an immutable React state snapshot until cleanup.
      // Retain files by reference and use the native worker clone exactly once.
      payload=initial;
      boot();
    },
    postMessage:send,
    terminate:close
  };
  return controller;
}
