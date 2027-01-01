import {RunError} from "@/domain/runs/engine";

// Coordinates one server's short lease request, never the simulation.
// The database still decides revision conflicts, access and expiration.
// A waiting caller can observe a durable lease through its own authorized
// read. It cannot inherit a claim, its result or the right to write.
type Flight={done:Promise<void>;waiting:number;begin:()=>void;close:()=>void};
type Scope={workspaceId:string;id:string;rev:number;part:number};
const capacity={groups:2048,perWorkspace:256,waiting:4096,perGroup:64,waitMs:4500};
const busy=()=>new RunError("conflict","Search claims are busy. Check this group's status before trying again.");

export function createClaimWindow(options:Partial<typeof capacity>={}){
  const limit={...capacity,...options};
  if(Object.values(limit).some(n=>!Number.isSafeInteger(n)||n<1||n>1_000_000))throw Error("Invalid claim limit.");
  const active=new Map<string,Flight>();
  const usage=new Map<string,number>();
  const totals={since:new Date().toISOString(),submitted:0,joined:0,observed:0,refresh:0,limited:0,expired:0};
  let waiting=0;

  function enter({workspaceId,id,rev,part}:Scope){
    const key=JSON.stringify([workspaceId,id,rev,part]);
    const current=active.get(key);
    if(current){
      if(waiting>=limit.waiting||current.waiting>=limit.perGroup){
        totals.limited++;
        throw busy();
      }
      current.waiting++;waiting++;totals.joined++;
      // Never return a leader's outcome, error object or completion value.
      return {first:false as const,settled:current.done};
    }
    const count=usage.get(workspaceId)??0;
    if(count>=limit.perWorkspace||active.size>=limit.groups){
      totals.limited++;
      throw busy();
    }
    let finish!:()=>void;
    const done=new Promise<void>(resolve=>{finish=resolve;});
    let started=false;
    const by=performance.now()+limit.waitMs;
    function expire(){
      if(active.get(key)!==flight)return;
      totals.expired++;
      close();
    }
    const timer=setTimeout(expire,limit.waitMs);
    function close(){
      // The old request may finish after an expired window is replaced.
      if(active.get(key)!==flight)return;
      clearTimeout(timer);
      active.delete(key);
      waiting-=flight.waiting;
      const rest=usage.get(workspaceId)!-1;
      if(rest===0)usage.delete(workspaceId);
      else usage.set(workspaceId,rest);
      finish();
    }
    function begin(){
      if(performance.now()>=by)expire();
      if(active.get(key)!==flight||started)throw busy();
      started=true;
      totals.submitted++;
    }
    const flight={done,waiting:0,begin,close};
    active.set(key,flight);
    usage.set(workspaceId,count+1);
    return {first:true as const,begin,close};
  }
  function observe(known:boolean){
    if(known)totals.observed++;
    else totals.refresh++;
  }
  const report=()=>({...totals,active:active.size,waiting,limits:{...limit}});
  return {enter,observe,report};
}

export type ClaimWindow=ReturnType<typeof createClaimWindow>;
export type ClaimReport=ReturnType<ClaimWindow["report"]>;
const runtime=globalThis as typeof globalThis & {fabric1SweepClaims?:ClaimWindow};
export const claimWindow=runtime.fabric1SweepClaims??=createClaimWindow();
