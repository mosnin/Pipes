// Local reduction of a single installation's clock log. The disclosure
// contains aggregate durations, event counts and digests only. No part
// names, absolute timestamps, messages, workspace IDs or event payloads.
import {canonical} from "./assignment.mjs";
const record=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&
  Object.keys(v).length===keys.split(" ").length&&keys.split(" ").every(k=>Object.hasOwn(v,k));
function check(condition,reason){
  if(!condition)throw Error(reason);
}
const whole=(n,min=0,max=315576000000)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const cap=100000;
const states="UQR?";
const hashRef=(v,kind)=>typeof v==="string"&&v.length===68&&v.startsWith(kind+"_")&&/^[0-9a-f]{64}$/.test(v.slice(4));
async function digest(tag,data){
  const bytes=new TextEncoder().encode(canonical(data));
  const result=await globalThis.crypto.subtle.digest("SHA-256",bytes);
  return tag+"_"+Array.from(new Uint8Array(result),v=>v.toString(16).padStart(2,"0")).join("");
}
function header(data){
  const {request,sizes,crews,duration,split,basis}=data;
  check(hashRef(request,"frq"),"Use the reviewed repair request.");
  check(whole(duration,2)&&whole(split,1,duration-1),"Use positive durations in milliseconds and an interior split.");
  check(basis==="synthetic"||basis==="observed","Specify synthetic or observed data.");
  check(Array.isArray(sizes)&&whole(sizes.length,1,24)&&sizes.every(n=>whole(n,1,192)),
    "Give one positive size for every repair group.");
  const parts=sizes.reduce((a,b)=>a+b,0);
  check(parts<=192&&whole(crews,1,parts),"Check the cause count and observed crew limit.");
  return {request,sizes:sizes.slice(),crews,duration,split,basis};
}
// Each part contributes to exactly one of four duration counters per
// window, even when queued or unobserved. Final two columns count exits.
const row=()=>[0,0,0,0,0,0];
export async function tallyClocks(input){
  check(record(input,"format request sizes crews duration split basis initial changes")&&
    input.format==="fabric1.clock-log.v1","Choose a clock log with only the documented fields.");
  const layout=header(input);
  const {sizes,duration,split,crews}=layout;
  const groups=sizes.flatMap((size,i)=>Array(size).fill(i));
  const {initial,changes}=input;
  check(typeof initial==="string"&&initial.length===groups.length&&/^[UQR?]+$/.test(initial),
    "Start every cause in U, Q, R or ? in group order.");
  check(Array.isArray(changes)&&changes.length<=cap,"Use at most 100,000 changes.");
  const current=initial.split(""),last=groups.map(()=>0);
  const fit=sizes.map(row),test=sizes.map(row);
  let active=current.filter(c=>c==="R").length;
  let peak=active,timestamp=0,ordinal=-1,coincident=0,events=0;
  function finish(){
    check(active<=crews,"Simultaneous repairs exceed the observed crews at "+timestamp+" ms.");
    peak=Math.max(peak,active);
    if(events>1)coincident+=events;
  }
  function advance(i,t){
    const k=states.indexOf(current[i]),g=groups[i],start=last[i];
    if(start<split)fit[g][k]+=Math.min(t,split)-start;
    if(t>split)test[g][k]+=t-Math.max(start,split);
    last[i]=t;
  }
  for(let j=0;j<changes.length;j++){
    const entry=changes[j];
    const message="Review change "+(j+1)+". ";
    check(Array.isArray(entry)&&entry.length===3,message+"Use [milliseconds, cause index, state].");
    const [t,i,next]=entry;
    check(whole(t,1,duration)&&whole(i,0,groups.length-1)&&typeof next==="string"&&
      next.length===1&&states.includes(next),message+"Check time, index or state.");
    if(t!==timestamp){finish();events=0;}
    check(t>timestamp||t===timestamp&&i>ordinal,message+"Sort by time then index and report each cause once per instant.");
    timestamp=t;ordinal=i;
    const from=current[i];
    check(from!==next,message+"The state did not change.");
    check(from!=="Q"||next!=="U",message+"A waiting cause cannot recover without active repair. Mark missing time with ?.");
    advance(i,t);
    const table=t<=split?fit:test;
    if(from==="U"&&(next==="Q"||next==="R")){table[groups[i]][4]++;events++;}
    if(from==="R"&&next==="U"){table[groups[i]][5]++;events++;}
    active+=Number(next==="R")-Number(from==="R");
    current[i]=next;
  }
  finish();
  for(let i=0;i<groups.length;i++)advance(i,duration);
  const payload={format:"fabric1.clock-totals.v1",...layout,peak,fit,test,coincident,
    changes:changes.length,external_action_authorized:false,log:await digest("fcl",input)};
  return {...payload,reference:await digest("fce",payload)};
}

export async function checkClocks(input,expected){
  check(record(input,"format request sizes crews duration split basis peak fit test coincident changes external_action_authorized log reference")&&
    input.format==="fabric1.clock-totals.v1"&&input.external_action_authorized===false&&
    hashRef(input.reference,"fce")&&hashRef(input.log,"fcl")&&input.request===expected,
    "Choose totals made for this exact repair request.");
  const {sizes,crews,duration,split}=header(input);
  check(whole(input.changes,0,cap)&&whole(input.peak,0,crews)&&
    whole(input.coincident,0,input.changes)&&input.coincident!==1,"Check the change and crew counts.");
  let exits=0;
  for(const [rows,span] of [[input.fit,split],[input.test,duration-split]]){
    check(Array.isArray(rows)&&rows.length===sizes.length,"Give one totals row per group and period.");
    let work=0;
    for(let j=0;j<rows.length;j++){
      const values=rows[j],capacity=sizes[j]*span;
      check(Array.isArray(values)&&values.length===6&&values.every(v=>whole(v,0,capacity)),
        "Use six nonnegative integer totals per row.");
      const [up,queue,active,missing,faults,repairs]=values;
      check(up+queue+active+missing===capacity&&faults<=up&&repairs<=active&&
        Math.abs(faults-repairs)<=sizes[j]+missing,"The exposure or event totals do not balance.");
      exits+=faults+repairs;
      work+=active;
    }
    check(work<=span*input.peak,"Repair time exceeds the recorded crew limit.");
  }
  check(exits<=input.changes&&input.coincident<=exits,"Event counts exceed changes.");
  const {reference,...body}=structuredClone(input);
  check(reference===await digest("fce",body),"The clock totals have changed.");
  return {...body,reference};
}
