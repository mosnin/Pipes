// Local replay only. No network, tool calls, session state or actuator I/O.
import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const maximumFile=32*1024*1024;
const maximumLine=65536;
const assert=(ok,code)=>{if(!ok)throw new Error(code);};
const exact=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const name=v=>typeof v==="string"&&v.length>0&&v.length<=2200&&/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(v);
const labels=(a,root=false)=>Array.isArray(a)&&a.every((s,i)=>(name(s)||(root&&s===""))&&(!i||s>a[i-1]));
const canonical=v=>v===null||typeof v!=="object"?JSON.stringify(v):
  Array.isArray(v)?"["+v.map(canonical).join(",")+"]":
    "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
const value=v=>typeof v==="string"&&v.length>0&&v.length<=256&&/^[a-zA-Z0-9_.-]+$/.test(v);
const valid=(r,n)=>Array.isArray(r.values)&&r.values.length===n&&r.values.every(value)&&
  (r.event==="#done"||r.event==="#tick"||name(r.event));
const key=r=>JSON.stringify([r.event,r.values]);

// Supply the expected reference independently of the downloaded table.
// The digest detects drift and does not identify or authenticate a signer.
export function openController(d,expected){
  assert(/^fwd_[0-9a-f]{64}$/.test(expected),"missing_device_reference");
  assert(exact(d,["format","view","memory","external_action_authorized"])&&
    d.format==="fabric1.watch.v1"&&d.external_action_authorized===false,"controller_format");
  assert(exact(d.view,["fields","events"])&&labels(d.view.fields,true)&&labels(d.view.events)&&
    d.view.fields.length<=42&&d.view.events.length<=74,"invalid_reading_scope");
  const outside=new Set(d.view.events),n=d.view.fields.length;
  assert(Array.isArray(d.memory)&&d.memory.length>0&&d.memory.length<=16000,"memory_limit");
  let count=0;
  const rows=d.memory.map(row=>{
    assert(exact(row,["command","on"])&&Array.isArray(row.on)&&row.on.length&&
      (row.command===null||(name(row.command)&&!outside.has(row.command))),"invalid_command");
    const out=new Map();
    for(const step of row.on){
      assert(++count<=180000,"outcome_limit");
      assert(exact(step,["reading","to"])&&Number.isInteger(step.to)&&step.to>=0&&step.to<d.memory.length,
        "invalid_transition");
      const r=step.reading;
      assert(exact(r,["event","values"])&&valid(r,n)&&
        (r.event===row.command||outside.has(r.event)||r.event==="#done"||r.event==="#tick"),"invalid_reading");
      const k=key(r);
      assert(!out.has(k),"ambiguous_reading");
      out.set(k,step.to);
    }
    return {command:row.command,out};
  });
  assert("fwd_"+createHash("sha256").update(canonical(d)).digest("hex")===expected,"controller_changed");
  let at=0,step=0,ended=false,issue;
  const status=()=>({
    device:expected,accepted:step,external_action_authorized:false,
    ...(issue?{status:"stopped",failed:step+1,reason:issue}:
      ended?{status:"complete"}:{status:"possible",row:at,command:rows[at].command})
  });
  function observe(r){
    if(issue)return false;
    if(ended)issue="after_completion";
    else if(!exact(r,["step","event","values"])||!valid(r,n))issue="invalid_report";
    else if(r.step!==step+1)issue="sequence_gap_or_repeat";
    else {
      const next=rows[at].out.get(key(r));
      if(next===undefined)issue="unexpected_reading";
      else {at=next;step++;ended=r.event==="#done";}
    }
    return !issue;
  }
  return {observe,status};
}

const parse=bytes=>JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
export async function replayLines(controller,input){
  let rest=Buffer.alloc(0);
  function consume(line){
    if(line.length>maximumLine)return controller.observe(null);
    try{return controller.observe(parse(line));}
    catch{return controller.observe(null);}
  }
  for await(const chunk of input){
    const buf=Buffer.concat([rest,Buffer.from(chunk)]);
    let from=0,to;
    while((to=buf.indexOf(10,from))!==-1){
      if(!consume(buf.subarray(from,to)))return controller.status();
      from=to+1;
    }
    rest=buf.subarray(from);
    if(rest.length>maximumLine){controller.observe(null);return controller.status();}
  }
  if(rest.length)consume(rest);
  return controller.status();
}

async function readTable(path){
  const file=await open(path,"r");
  try{
    const stat=await file.stat();
    assert(stat.isFile()&&stat.size>0&&stat.size<=maximumFile,"controller_size");
    const buf=Buffer.alloc(stat.size+1);
    let at=0;
    for(;;){
      const {bytesRead}=await file.read(buf,at,buf.length-at,null);
      if(!bytesRead)break;
      at+=bytesRead;
      assert(at<=stat.size,"file_changed");
    }
    assert(at===stat.size,"file_changed");
    return parse(buf.subarray(0,at));
  }finally{await file.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    assert(process.argv.length===4,"usage");
    const d=await readTable(process.argv[2]);
    const result=await replayLines(openController(d,process.argv[3]),process.stdin);
    console.log(JSON.stringify(result));
    if(result.status==="stopped")process.exitCode=1;
  }catch(e){
    // Neither input paths nor reading contents belong in an error log.
    const reason=(e instanceof Error&&/^[a-z_]{3,42}$/.test(e.message))?e.message:"invalid_input";
    console.error(JSON.stringify({status:"invalid",reason,external_action_authorized:false}));
    process.exitCode=2;
  }
}
