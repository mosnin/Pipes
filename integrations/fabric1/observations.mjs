// One approved seat. Only the issuer reads project state. The evidence
// source gets the identity of the job and units, never the target value,
// expected times, project input, credentials or task instructions.
import {canonical,contract} from "./assignment.mjs";
import {toolOutput} from "./study.mjs";

export const observerContract="9481d3026bdeff6f32342704d0771bbe7e6f60794ddd5e90d37371485d967cb3";
const tag="fabric1.observation-order.v1";
const role="Handoff observer";
const encoder=new TextEncoder();
const isObject=v=>!!v&&typeof v==="object"&&!Array.isArray(v)&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const exact=(o,keys)=>isObject(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const safe=(v,n)=>typeof v==="string"&&v.length<=n&&!Array.from(v).some(c=>c.charCodeAt(0)<32);
const matches=(v,re)=>typeof v==="string"&&re.test(v);
const key=v=>matches(v,/^[A-Za-z][a-zA-Z0-9_-]{0,47}$/)&&!Object.hasOwn(Object.prototype,v);
const real=n=>Number.isFinite(n)&&(!Number.isInteger(n)||Number.isSafeInteger(n));
const whole=(n,max,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const tick=t=>whole(t,1_500_000);
const instant=t=>whole(t,8640000000000000,1);
const money=n=>whole(n,1_000_000_000_000);
const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
  encoder.encode(text))),n=>n.toString(16).padStart(2,"0")).join("");
const clone=entry=>structuredClone(entry);
const identity=["project","version","review","task","attempt","expected","path","unit","clock","round","seat"];

export function validLookup(v){
  return exact(v,identity)&&matches(v.project,/^prj_[a-f0-9]{32}$/)&&matches(v.version,/^bp_[a-f0-9]{32}$/)&&
    matches(v.expected,/^fag_[a-f0-9]{64}$/)&&key(v.review)&&key(v.task)&&v.review!==v.task&&
    whole(v.attempt,4,1)&&whole(v.round,64,1)&&whole(v.seat,32,1)&&
    safe(v.path,1024)&&v.path.trim().length>0&&safe(v.unit,80)&&
    exact(v.clock,["origin","dt","unit"])&&real(v.clock.origin)&&real(v.clock.dt)&&v.clock.dt>0&&safe(v.clock.unit,80);
}

function validOrder(p){
  return exact(p,["format","environment","subject","issuedAt","before","cap","external_action_authorized"])&&
    p.format===tag&&["workspace","sample"].includes(p.environment)&&validLookup(p.subject)&&
    instant(p.issuedAt)&&instant(p.before)&&p.before-p.issuedAt>=20_000&&p.before-p.issuedAt<=900_000&&
    money(p.cap)&&p.external_action_authorized===false;
}
export async function sealObservation(input){
  if(!validOrder(input))throw Error("check_order");
  const order=clone(input);
  const bytes=canonical(order);
  if(encoder.encode(bytes).length>8_000)throw Error("check_order_size");
  return {reference:"fho_"+await digest(bytes),order};
}
export async function openObservation(value){
  if(!exact(value,["order","reference"])||!matches(value.reference,/^fho_[0-9a-f]{64}$/))
    throw Error("check_reference");
  const ref=value.reference;
  const file=await sealObservation(value.order);
  if(file.reference!==ref)throw Error("check_reference");
  return file;
}
export function acceptsRecord(subject,out){
  return validLookup(subject)&&exact(out,["format","subject","evidence","issued","arrived","value"])&&
    out.format==="fabric1.observed-job.v1"&&validLookup(out.subject)&&canonical(out.subject)===canonical(subject)&&
    matches(out.evidence,/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/)&&tick(out.issued)&&tick(out.arrived)&&real(out.value);
}
export async function recordDigest(subject,out){
  if(!acceptsRecord(subject,out))throw Error("check_observation");
  return "for_"+await digest(canonical(out));
}

// A private status endpoint can only replay bounded, known receipt fields.
// This checks structure and accounting. Trust in the record still comes from
// the operator's source, project history and protected journal.
export function validReceipt(r){
  const keys=["format","environment","reference","status","calls","unresolvedMicros","committedMicros","external_action_authorized"];
  if(!isObject(r)||!matches(r.reference,/^fho_[a-f0-9]{64}$/)||r.format!=="fabric1.observation-receipt.v1"||
    r.external_action_authorized!==false||!["workspace","sample"].includes(r.environment)||!whole(r.calls,3)||
    !money(r.unresolvedMicros)||!money(r.committedMicros))return false;
  if(r.status==="held"||r.status==="unavailable"){
    if(!exact(r,[...keys,"reason"])||r.committedMicros!==0||r.unresolvedMicros!==0)return false;
    return r.status==="held"?r.calls===0&&["check_environment","check_window","check_budget","check_original_record",
      "check_worker_grant"].includes(r.reason):r.calls===1&&r.reason==="check_assignment";
  }
  if(!matches(r.evidence,/^for_[a-f0-9]{64}$/))return false;
  if(r.status==="check")return exact(r,[...keys,"evidence","reason"])&&r.committedMicros===0&&
    (r.reason==="verify_report"?r.calls>=2:r.calls===1&&["verify_claim","verify_lease"].includes(r.reason));
  return exact(r,[...keys,"evidence"])&&["recorded","stopped"].includes(r.status)&&r.unresolvedMicros===0&&r.calls>=2;
}
export async function matchObservation(envelope,report,record){
  const file=await openObservation(envelope);
  if(!validReceipt(report)||report.environment!==file.order.environment||report.reference!==file.reference||
    report.committedMicros>file.order.cap||report.unresolvedMicros!==(report.status==="check"?file.order.cap:0))
    throw Error("check_receipt");
  const receipt=clone(report);
  if(record!==undefined&&(!receipt.evidence||receipt.evidence!==await recordDigest(file.order.subject,record)))
    throw Error("check_original_record");
  return receipt;
}

function verify(q,w,ask,cap){
  return isObject(w)&&w.role===role&&w.effect==="read"&&w.taskId===ask.task&&w.attempt===ask.attempt&&
    w.input===""&&Array.isArray(w.inputs)&&!w.inputs.length&&instant(w.until)&&w.costLimitMicros===cap&&
    !["measurement","signal","turn","toolkit","runId","routes","voteLimit"].some(k=>Object.hasOwn(w,k))&&
    isObject(q)&&q.ticket===[ask.project,ask.task,ask.attempt].join(".")&&q.external_action_authorized===false&&
    tick(q.issued)&&tick(q.earliest)&&tick(q.latest)&&q.issued<q.earliest&&q.earliest<=q.latest&&real(q.value)&&
    ["review","expected","path","unit","version","round","seat"].every(k=>ask[k]===q[k])&&
    exact(q.clock,["origin","dt","unit"])&&canonical(q.clock)===canonical(ask.clock);
}

// Parameterized clock and session for deterministic local tests. A live adapter
// has no route for a simulator file. The only application method is work_project.
async function execute(session,envelope,record,{now=Date.now,signal,costMicros=0}={},sample=false){
  const file=await openObservation(envelope);
  const {order,reference}=file;
  const {subject,cap,before,environment}=order;
  const {project,version,attempt,review,expected,task:taskId}=subject;
  const live=()=>!signal?.aborted&&instant(now())&&now()>=order.issuedAt&&now()<before;
  let calls=0,unresolvedMicros=0,committedMicros=0;
  const receipt=(status,reason)=>({format:"fabric1.observation-receipt.v1",reference,environment,status,calls,
    unresolvedMicros,committedMicros,...(reason&&{reason}),external_action_authorized:false});
  const stop=reason=>receipt("held",reason);
  if(environment!==(sample?"sample":"workspace"))return stop("check_environment");
  if(!live())return stop("check_window");
  if(!money(costMicros)||costMicros>cap)return stop("check_budget");
  if(!acceptsRecord(subject,record))return stop("check_original_record");
  const observed=clone(record);
  const evidence=await recordDigest(subject,observed);
  try{
    const tools=await session.tools();
    if(tools.length!==1||tools[0].name!=="work_project"||await digest(contract(tools[0]))!==observerContract)
      return stop("check_worker_grant");
  }catch{return stop("check_worker_grant");}
  async function call(args){
    calls++;
    const result=toolOutput(await session.call("work_project",clone(args)));
    if(!isObject(result)||result.projectId!==project||!isObject(result.change)||typeof result.replayed!=="boolean")
      throw Error("bad_ack");
    return result;
  }
  const leaseSeconds=Math.min(90,Math.floor((before-now())/1000));
  if(!live()||leaseSeconds<15)return stop("check_window");
  const scope="observer."+reference;
  const check=reason=>({...receipt("check",reason),evidence});
  unresolvedMicros=cap;
  let claim;
  try{
    claim=await call({op:"claim",key:scope+".claim",project,taskId,role,leaseSeconds,readOnly:true,timed:true,
      timedGuard:{version,review,expected,attempt,cap,before}});
  }catch{return check("verify_claim");}
  if(!claim.work&&!claim.replayed&&["idle","busy"].includes(claim.change.type)){
    unresolvedMicros=0;
    return receipt("unavailable","check_assignment");
  }
  const w=claim.work,q=w?.timed;
  const match=change=>change.taskId===taskId&&change.attempt===attempt;
  if(claim.change.type!=="claimed"||!match(claim.change)||claim.state!=="running"||claim.replayed||
    !verify(q,w,subject,cap))return check("verify_lease");
  // A genuine contradictory reading must reach the project. Only Fabric1
  // decides whether to accept the record or retain a failed finding.
  const {issued,arrived,value}=observed;
  const command={op:"report",key:scope+".report",project,taskId,attempt,costMicros,success:true,
    result:JSON.stringify({ticket:q.ticket,unit:subject.unit,issued,arrived,value,evidence:observed.evidence})};
  const current=()=>live()&&now()<w.until;
  if(!current())return check("verify_lease");
  let answer;
  try{answer=await call(command);}
  catch(e){
    if(!current()||!(e instanceof TypeError||e?.name==="TimeoutError"||e?.message==="service_unavailable"))
      return check("verify_report");
    try{answer=await call(command);}catch{return check("verify_report");}
  }
  const ack=answer.change;
  if(!match(ack)||!["completed","failed"].includes(ack.type)||ack.costMicros!==costMicros||
    !(ack.type==="failed"?answer.state==="failed":["running","paused","completed","failed","canceled"].includes(answer.state))||
    answer.work||answer.reservation)return check("verify_report");
  unresolvedMicros=0;
  committedMicros=costMicros;
  return {...receipt(ack.type==="completed"?"recorded":"stopped"),evidence};
}

export async function runObservation(session,file,record,options){
  return execute(session,file,record,options);
}

// Keep simulation separate from an MCP session. Rehearsals use the local
// command interpreter and synthetic records, with no client or credentials.
export function practiceObservation(schema,apply,file,record,options){
  const local={tools:async()=>[{name:"work_project",inputSchema:schema}],
    call:(_name,args)=>apply(args)};
  return execute(local,file,record,options,true);
}
