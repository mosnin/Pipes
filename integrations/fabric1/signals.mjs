// Fixed public protocol. No shell, prompts, actuation or role escalation.
// The caller owns its evidence adapter. Never invoke commands from the server.
import {toolOutput} from "./study.mjs";
const object=o=>o!==null&&typeof o==="object"&&!Array.isArray(o);
const fields=(o,names)=>object(o)&&Object.keys(o).every(k=>names.includes(k));
const match=(v,r)=>typeof v==="string"&&r.test(v);
const number=n=>typeof n==="number"&&Number.isFinite(n);
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const short=(s,n)=>typeof s==="string"&&s.length<=n;
const role=v=>v==="Collector"||v==="Controller";
const key=/^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const receipt=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/;
const shape="fabric1.signal-worker.v1";
const format=(status,other={})=>({format:shape,status,...other,external_action_authorized:false});

function valid(input){
  return fields(input,["project","expected","role","batch","tasks","parallel","leaseSeconds","budgetMicros"])&&
    match(input.project,/^prj_[a-f0-9]{32}$/)&&match(input.expected,/^frc_[a-f0-9]{64}$/)&&
    role(input.role)&&match(input.batch,/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/)&&
    Array.isArray(input.tasks)&&input.tasks.length>0&&input.tasks.length<=32&&
    input.tasks.every(t=>match(t,key))&&new Set(input.tasks).size===input.tasks.length&&
    (input.parallel===undefined||whole(input.parallel)&&input.parallel>=1&&input.parallel<=8)&&
    (input.leaseSeconds===undefined||whole(input.leaseSeconds)&&input.leaseSeconds>=15&&input.leaseSeconds<=900)&&
    whole(input.budgetMicros)&&input.budgetMicros<=Number.MAX_SAFE_INTEGER;
}

function verify(job,work,id){
  const q=work?.signal;
  if(!object(work)||work.effect!=="read"||work.role!==job.role||work.taskId!==id||
      !whole(work.attempt)||!work.attempt||!whole(work.costLimitMicros)||!whole(work.until)||
      work.input!==""||!Array.isArray(work.inputs)||work.inputs.length||!object(q)||
      q.ticket!==[job.project,id,work.attempt].join(".")||q.expected!==job.expected||
      !q.path||!short(q.path,1024)||!short(q.unit,80)||!short(q.timeUnit,80)||
      !number(q.hold)||q.hold<0||work.toolkit||work.routes||work.turn||work.measurement)return;
  const common={ticket:q.ticket,path:q.path,unit:q.unit,timeUnit:q.timeUnit,hold:q.hold,expected:q.expected};
  if(job.role==="Collector"&&q.kind==="collect"&&whole(q.issuedAt)&&q.issuedAt<work.until&&whole(q.freshMs)&&q.freshMs>0&&
    number(q.error)&&q.error>=0&&number(q.lo)&&number(q.hi)&&q.lo<=q.hi)
    return {...common,kind:q.kind,lo:q.lo,hi:q.hi,error:q.error,issuedAt:q.issuedAt,freshMs:q.freshMs};
  if(job.role==="Controller"&&q.kind==="confirm"&&match(q.exact,/^-?[0-9]{1,270}(?:\/[1-9][0-9]{0,269})?$/)&&
    Array.isArray(q.posts)&&q.posts.length<=5&&
    q.posts.every(r=>object(r)&&r.path&&short(r.path,1024)&&whole(r.index)&&r.index<=4&&whole(r.validThrough))&&
    new Set(q.posts.map(r=>r.path)).size===q.posts.length&&q.key===(q.posts.map(r=>r.index).join("")||"*"))
    return {...common,kind:q.kind,key:q.key,exact:q.exact,posts:q.posts.map(({path,index,validThrough})=>({path,index,validThrough}))};
}

function build(q,out,limit,now){
  if(!object(out)||!whole(out.costMicros)||out.costMicros>limit)return;
  const {evidence,costMicros}=out;
  if(out.unavailable===true&&fields(out,["costMicros","unavailable"]))
    return {success:false,result:"Evidence unavailable",costMicros};
  if(!match(evidence,receipt))return;
  const row={ticket:q.ticket,evidence};
  if(q.kind==="collect"){
    const {value,unit,atMs}=out;
    if(!fields(out,["evidence","costMicros","unit","value","atMs"])||!number(value)||unit!==q.unit||
      value<q.lo-q.error||value>q.hi+q.error||!whole(atMs)||atMs<q.issuedAt||atMs>now||atMs+q.freshMs<now)return;
    return {success:true,result:JSON.stringify({...row,unit,value,atMs}),costMicros};
  }
  if(!fields(out,["evidence","costMicros","key","exact"])||out.exact!==q.exact||out.key!==q.key)return;
  return {success:true,result:JSON.stringify({...row,key:q.key,exact:q.exact}),costMicros};
}

// One bounded pass over explicit assignments. The same batch key always
// derives the same claim and report key per task, including after a restart.
// Never repeat a callback for an ambiguous earlier claim.
export async function runSignalJobs(session,input,adapter,{signal,now=Date.now}={}){
  if(!valid(input)||typeof adapter!=="function")return format("stopped",{reason:"check_assignment",calls:0});
  const job=structuredClone(input);
  const {role,project,tasks,batch,parallel=1,leaseSeconds=120}=job;
  let calls=0,committed=0,reserved=0,next=0,stop="";
  const cap=Math.floor(job.budgetMicros/tasks.length);
  const rows=tasks.map(taskId=>({taskId,state:"unstarted"}));
  const finish=()=>format(stop?"stopped":signal?.aborted?"paused":rows.every(r=>r.state==="recorded")?"complete":"partial",
    {project,role,batch,calls,committedMicros:committed,unresolvedMicros:reserved,rows,...(stop?{reason:stop}:{})});
  const halt=(row,reason)=>{stop||=reason;row.state="check";};
  if(signal?.aborted)return finish();
  try{
    const tool=(await session.tools()).find(t=>t.name==="work_project");
    const fields=tool?.inputSchema?.properties;
    if(!object(fields)||fields.signal?.type!=="boolean"||fields.signalGuard?.type!=="object"||
      !["expected","cap"].every(k=>Object.hasOwn(fields.signalGuard.properties??{},k))||
      !["op","project","role","readOnly","taskId","leaseSeconds","key","attempt","success","result","costMicros"].every(k=>Object.hasOwn(fields,k))){
      stop="check_signal_support";return finish();
    }
  }catch{stop="check_workspace_and_grant";return finish();}
  async function rpc(command,retry=false){
    calls++;
    try{return toolOutput(await session.call("work_project",command));}
    catch(e){
      // Only a dropped report can be resent. Never replay an adapter.
      if(retry&&!signal?.aborted&&(e instanceof TypeError||e?.name==="TimeoutError"||e?.message==="service_unavailable"))
        return rpc(command,false);
      return undefined;
    }
  }
  async function handle(row){
    const {taskId}=row;
    const scope="signal."+batch+"."+role+"."+taskId;
    // Reserve the per-task share before the call. In a lost reply the
    // server may have already allocated a lease against that amount.
    reserved+=cap;
    const reply=await rpc({project,taskId,role,key:scope+".claim",op:"claim",leaseSeconds,readOnly:true,signal:true,
      signalGuard:{expected:job.expected,cap}});
    if(!reply||reply.projectId!==project||!reply.change)return halt(row,"check_claim");
    if(!reply.work){
      if(["idle","busy"].includes(reply.change.type)){reserved-=cap;row.state="unavailable";return;}
      return halt(row,"check_prior_attempt");
    }
    const w=reply.work,q=verify(job,w,taskId);
    if(!q||reply.change.type!=="claimed"||reply.change.taskId!==taskId||reply.change.attempt!==w.attempt||
      reply.state!=="running"||reply.replayed!==false)return halt(row,"check_assignment_and_lease");
    row.attempt=w.attempt;
    row.limitMicros=w.costLimitMicros;
    if(row.limitMicros>cap)return halt(row,"check_budget");
    reserved+=row.limitMicros-cap;
    const expires=Math.min(w.until,...(q.posts??[]).map(r=>r.validThrough+1));
    if(signal?.aborted||stop||now()>=expires)return halt(row,"check_lease");
    let out;
    try{out=await adapter(structuredClone(q),{taskId,attempt:w.attempt,limitMicros:w.costLimitMicros,expires,signal});}
    catch{return halt(row,"check_evidence_adapter");}
    const at=now();
    const result=build(q,out,w.costLimitMicros,at);
    if(!result||at>=expires||signal?.aborted)return halt(row,"check_evidence_and_lease");
    const ack=await rpc({project,taskId,attempt:w.attempt,key:scope+".report",op:"report",...result},true);
    if(!ack||ack.projectId!==project||ack.change?.taskId!==taskId||ack.change?.attempt!==w.attempt||
      ack.change.costMicros!==result.costMicros||ack.change.type!==(result.success?"completed":"failed"))
      return halt(row,"check_report");
    reserved-=row.limitMicros;
    committed+=result.costMicros;
    row.costMicros=result.costMicros;
    row.state=result.success?"recorded":"unavailable";
  }
  async function worker(){
    while(!stop&&!signal?.aborted&&next<tasks.length){
      const row=rows[next++];
      try{await handle(row);}catch{halt(row,"check_receipt");}
    }
  }
  await Promise.all(Array.from({length:Math.min(parallel,tasks.length)},worker));
  return finish();
}
