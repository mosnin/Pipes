// Bounded, dependency-free study admission for both the workspace and MCP.
// An input file defines a fixed family. Budgets and authority belong to the caller.
import {planStudy,runStudy} from "./study.mjs";

const format="fabric1.study-batch.v1";
const receipt="fabric1.study-batch-result.v1";
const only=(t,names)=>!!t&&typeof t==="object"&&!Array.isArray(t)&&Object.keys(t).every(k=>names.includes(k));
const integer=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi;
const label=v=>typeof v==="string"&&/^[A-Za-z][a-zA-Z0-9_-]{0,31}$/.test(v)&&!Object.hasOwn(Object.prototype,v);
function stable(value) {
  if(Array.isArray(value))return value.map(stable);
  if(value&&typeof value==="object")
    return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]));
  return value;
}
const encode=x=>JSON.stringify(stable(x));
export async function batchId(raw){
  const data=new TextEncoder().encode(encode(raw));
  const digest=await globalThis.crypto.subtle.digest("SHA-256",data);
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
}
const rejected=error=>({error,maximum:0,items:[],methods:[]});

export function requestFor(batch,index){
  const {mix,shift,items}=batch;
  const {source,options}=items[index];
  // Two comparisons per item even when the first reviewer is read-only.
  const comparisons=batch.comparisons??items.length*2;
  return structuredClone({format:"fabric1.study.v1",mix,shift,comparisons,source,...(options?{options}:{})});
}

export function planBatch(raw,draft=false) {
  if(!only(raw,["format","mix","shift","items","comparisons"])||raw.format!==format||
    !Array.isArray(raw.items)||!integer(raw.items.length,1,32))
    return rejected("check_batch");
  try {
    if(new TextEncoder().encode(JSON.stringify(raw)).length>512*1024)return rejected("batch_too_large");
  }catch{return rejected("check_batch");}
  const comparisons=raw.comparisons===undefined?raw.items.length*2:raw.comparisons;
  if(!integer(comparisons,raw.items.length*2,64))return rejected("check_family_size");
  let maximum=0;
  const ids=new Set(),sources=new Set(),methods=new Set(),items=[];
  for(const [i,item] of raw.items.entries()){
    if(!only(item,["id","source","options"])||!label(item.id)||ids.has(item.id))return rejected("check_item_id");
    ids.add(item.id);
    const assignment={format:"fabric1.study.v1",mix:raw.mix,shift:raw.shift,comparisons,
      source:item.source,options:item.options};
    const step=planStudy(assignment,draft);
    if(step.error)return {...rejected(step.error),at:i+1};
    const key=item.source.report??encode([item.source.version??item.source,item.options]);
    if(sources.has(key))return {...rejected("duplicate_study"),at:i+1};
    sources.add(key);
    maximum+=step.maximum;
    for(const m of step.calls)methods.add(m);
    items.push({id:item.id,mode:step.mode,maximum:step.maximum});
  }
  return {items,maximum,comparisons,methods:[...methods]};
}

export const validBounds=(budget,parallel)=>integer(budget,1,160)&&integer(parallel,1,4);

// An operator can choose which saved results to resume. Recheck the input
// hash, ID order, range and schema. No execution rights or calls are imported.
export async function remainingBatch(original,result){
  const plan=planBatch(original);
  if(plan.error||result?.format!==receipt||!Array.isArray(result.rows)||
    result.rows.length!==plan.items.length||result.id!==await batchId(original)||
    result.comparisons!==plan.comparisons)throw new Error("different_batch");
  const items=original.items.filter((item,i)=>{
    const row=result.rows[i];
    if(row?.id!==item.id)throw new Error("different_batch");
    // Only unstarted work is eligible. In particular, a lost write is
    // never resubmitted implicitly, even if a saved record is available.
    return row.status==="pending"&&!row.result;
  });
  if(!items.length)return;
  return structuredClone({...original,comparisons:plan.comparisons,items});
}

function overview(rows){
  const counts={};
  let weakest,losses=0;
  for(const row of rows){
    const {status,result}=row;
    counts[status]=(counts[status]??0)+1;
    const seen=result?.confirmation??result?.initial;
    if(!seen)continue;
    const margin=seen.proposed.bound-seen.target;
    losses+=seen.losses;
    if(!weakest||weakest.margin>margin)weakest={id:row.id,report:seen.report,
      path:seen.proposed.path,bound:seen.proposed.bound,target:seen.target,margin};
  }
  return {counts,losses,...(weakest?{weakest}:{})};
}

// Commit the worst-case tool count for a whole item before the first call.
// Completion can return unused capacity. Statistical allocation is fixed
// even if a reservation is never consumed. Failed requests are charged.
export async function runBatch(raw,send,{budget,parallel=2,draft=false,capture=false,signal,onEvent}={}){
  const plan=planBatch(raw,draft===true);
  if(plan.error||!validBounds(budget,parallel))return {format:receipt,status:"invalid",
    reason:plan.error??"check_call_budget",calls:0,rows:[],...(plan.at?{at:plan.at}:{})};
  const batch=structuredClone(raw);
  const id=await batchId(batch);
  const rows=plan.items.map(({id})=>({id,status:"pending"}));
  const queue=rows.map((_,i)=>i);
  const active=new Map();
  const controller=new AbortController();
  let calls=0,reserved=0,peak=0,reason,retryAfterSeconds;
  function emit(i,stage,extra={}){
    if(!onEvent)return;
    try {onEvent(structuredClone({id:rows[i].id,index:i,stage,calls,reserved,budget,...extra}));}
    catch {halt("observer_failed");}
  }
  function halt(code,wait){
    if(!reason||reason==="paused")reason=code;
    if(wait)retryAfterSeconds=Math.max(retryAfterSeconds??0,wait);
    controller.abort();
  }
  const pause=()=>halt("paused");
  if(signal?.aborted)pause();
  else signal?.addEventListener("abort",pause,{once:true});
  async function slot(i){
    const row=rows[i];
    let held=plan.items[i].maximum;
    let withdrawn=false;
    reserved+=held;
    row.status="running";
    emit(i,"start");
    try {
      const result=await runStudy(requestFor(batch,i),async(method,args)=>{
        if(held<=0||calls>=budget||controller.signal.aborted)throw new Error("interrupted");
        held--;reserved--;calls++;
        emit(i,"call",{method});
        if(controller.signal.aborted){
          // An observer can synchronously pause during the call notification.
          // The transport has not run. Undo both the reservation and the pending step.
          held++;reserved++;calls--;withdrawn=true;
          throw new Error("interrupted");
        }
        return await send(method,args);
      },{draft,capture,signal:controller.signal,onCheckpoint:(checkpoint,step)=>emit(i,"record",{checkpoint,step})});
      if(withdrawn)result.steps.pop();
      row.status=result.status;
      row.result=result;
      if(result.status==="stopped"||result.status==="invalid"){
        if(!reason||result.reason!=="interrupted")halt(result.reason??"interrupted",result.retryAfterSeconds);
      }
    }catch{
      row.status="stopped";
      halt("interrupted");
    }finally{
      reserved-=held;
      emit(i,"finish",{status:row.status,result:row.result});
    }
  }
  try {
    while(queue.length||active.size){
      while(queue.length&&!controller.signal.aborted&&active.size<parallel){
        const index=queue.findIndex(i=>plan.items[i].maximum<=budget-calls-reserved);
        if(index<0)break;
        const [i]=queue.splice(index,1);
        active.set(i,slot(i).finally(()=>active.delete(i)));
        peak=Math.max(peak,active.size);
      }
      if(!active.size)break;
      await Promise.race(active.values());
    }
  }finally{
    signal?.removeEventListener("abort",pause);
  }
  const status=reason==="paused"?"paused":reason?"stopped":queue.length?"limited":"complete";
  return {format:receipt,status,id,comparisons:plan.comparisons,mix:batch.mix,shift:batch.shift,
    maximum:plan.maximum,budget,calls,parallel,peak,...(reason?{reason}:{}),
    ...(retryAfterSeconds?{retryAfterSeconds}:{}),...overview(rows),rows};
}
