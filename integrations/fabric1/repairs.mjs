// Local advisory lookup on a separately reviewed policy. No credentials,
// discovery, network, file writes, simulator or model calls are required.
import {createHash} from "node:crypto";
import {openSync,closeSync,readSync,fstatSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {canonical} from "./assignment.mjs";

const digest=value=>createHash("sha256").update(canonical(value)).digest("hex");
function check(ok){if(!ok)throw Error("invalid_policy");}
const within=(n,end)=>Number.isSafeInteger(n)&&n>=0&&n<end;
const validID=v=>typeof v==="string"&&/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(v);
export function repairPolicy(document,expected){
  check(typeof expected==="string"&&/^frp_[a-f0-9]{64}$/.test(expected));
  check(document?.format==="fabric1.repair-policy.v1"&&document.external_action_authorized===false);
  // Take an immutable snapshot of the signed-off fields only. Commentary,
  // timings and computed statistics in a report cannot influence a decision.
  const {source,path}=document;
  check(typeof source==="string"&&/^fs_[a-f0-9]{64}$/.test(source)&&typeof path==="string"&&path.length<=2200);
  const model=structuredClone(document.model);
  const {groups,policies,reviews,hours,crews}=model??{};
  check(Number.isFinite(hours)&&hours>=1/60&&hours<=8760&&within(reviews-1,48)&&typeof reviews==="number");
  check(Array.isArray(groups)&&within(groups.length-1,24)&&Array.isArray(policies)&&within(policies.length-1,8));
  let states=1;
  const ids=[],stride=[],keys=new Set();
  for(const g of groups){
    check(validID(g?.id)&&!ids.includes(g.id)&&Array.isArray(g.causes)&&within(g.causes.length-1,192));
    ids.push(g.id);
    stride.push(states);
    states*=g.causes.length+1;
    check(states<=8192);
    for(const key of g.causes){
      check(typeof key==="string"&&key.length>0&&!keys.has(key));
      keys.add(key);
    }
  }
  check(keys.size<=192&&Number.isSafeInteger(crews)&&within(crews-1,keys.size));
  check(new Set(policies.map(p=>p?.id)).size===policies.length);
  const ranks=policies.map(p=>{
    check(validID(p?.id)&&Array.isArray(p.priority)&&p.priority.length===ids.length&&
      new Set(p.priority).size===ids.length&&p.priority.every(k=>ids.includes(k)));
    return p.priority.map(k=>ids.indexOf(k));
  });
  check(Array.isArray(document.rows)&&document.rows.length===reviews);
  const rows=document.rows.slice();
  const valid=new RegExp("^[0-"+(policies.length-1)+"]+$");
  for(const r of rows)check(typeof r==="string"&&r.length===states&&valid.test(r));
  const ref="frq_"+digest({method:"fabric1.recovery.v1",source,path,model});
  check(document.ref===ref&&document.digest===expected&&"frp_"+digest({ref,rows})===expected);
  if(document.stride!==undefined)check(canonical(document.stride)===canonical(stride));
  if(document.summary!==undefined)check(document.summary?.states===states);
  function choice(step,counts){
    if(!within(step,reviews)||!Array.isArray(counts)||counts.length!==ids.length)
      throw Error("incomplete_observation");
    let state=0;
    for(let i=0;i<ids.length;i++){
      if(!within(counts[i],groups[i].causes.length+1))throw Error("invalid_count");
      state+=stride[i]*counts[i];
    }
    const ordinal=Number(rows[step][state]);
    let left=crews;
    const teams=ids.map(()=>0);
    for(const group of ranks[ordinal]){
      teams[group]=Math.min(counts[group],left);
      left-=teams[group];
    }
    return {step,state,rule:policies[ordinal].id,teams,external_action_authorized:false};
  }
  return Object.freeze({source,path,ref,digest:expected,groups:Object.freeze(ids),states,crews,reviews,
    periodHours:hours/reviews,choice});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    const [file,expected,step,raw]=process.argv.slice(2);
    check(process.argv.length===6&&/^\d{1,2}$/.test(step)&&/^\d{1,3}(,\d{1,3}){0,23}$/.test(raw));
    const fd=openSync(file,"r");
    let source;
    try{
      const st=fstatSync(fd);
      check(st.isFile()&&st.size>0&&st.size<=4*1024*1024);
      const bytes=Buffer.alloc(st.size);
      check(readSync(fd,bytes,0,st.size,0)===st.size);
      source=JSON.parse(bytes.toString("utf8"));
    }finally{closeSync(fd);}
    const policy=repairPolicy(source,expected);
    process.stdout.write(JSON.stringify(policy.choice(Number(step),raw.split(",").map(Number)))+"\n");
  }catch{
    // Never echo private paths, observations or malformed policy content.
    process.stderr.write("Check the policy, trusted digest, review number and comma-separated counts.\n");
    process.exitCode=1;
  }
}
