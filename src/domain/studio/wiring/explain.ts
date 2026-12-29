import {fail} from "../format";
import type {Candidate,Study} from "./study";

export type Minimum={pick:number[];count:number;required:number[]};
function list(mask:number,n:number){
  const out:number[]=[];
  for(let i=0;i<n;i++)if(mask&(1<<i))out.push(i);
  return out;
}

/** Enumerate at most 4096 small subsets. Report a deterministic minimum,
 * multiplicity and members common to every minimum. */
export function minimum(n:number,accept:(mask:number)=>boolean):Minimum{
  if(n<0||n>12||!Number.isInteger(n))fail("Choose at most twelve positions.");
  let best:number[]|undefined,common=0,count=0;
  for(let mask=0;mask<1<<n;mask++){
    const picks=list(mask,n);
    if(best&&picks.length>best.length||!accept(mask))continue;
    if(!best||picks.length<best.length){best=picks;count=1;common=mask;}
    else{count++;common&=mask;}
  }
  return {pick:best??fail("No discriminating subset."),count,required:list(common,n)};
}

/** Keep a selected assignment and forbid changes to a subset of rows.
 * A different complete assignment exists iff some unlocked input can
 * directly switch to a spare or broadcast source, or the unlocked owner
 * dependency graph contains a cycle. Every nonempty change must either
 * use such a free output or displace another changed input. Conversely,
 * rotating any directed cycle is a legal simultaneous reassignment. */
export function forcing(allowed:boolean[][],broadcast:boolean[],assignment:number[]){
  const owner=broadcast.map((free,j)=>free?-1:assignment.indexOf(j));
  let escape=0;
  const needs=allowed.map((row,i)=>{
    let targets=0;
    for(let j=0;j<row.length;j++){
      if(j===assignment[i]||!row[j])continue;
      if(owner[j]<0)escape|=1<<i;
      else targets|=1<<owner[j];
    }
    return targets;
  });
  const n=needs.length;
  return minimum(n,locked=>{
    let moving=((1<<n)-1)&~locked;
    if(moving&escape)return false;
    while(moving){
      const start=moving;
      for(let i=0;i<n;i++)if(!(needs[i]&moving))moving&=~(1<<i);
      if(start===moving)return false;
    }
    return true;
  });
}

function cover(n:number,sets:number[]){
  return minimum(n,mask=>sets.every(row=>!!(row&mask)));
}

function different(left:Candidate,right:Candidate){
  return left.assignment.flatMap((j,i)=>right.assignment[i]===j?[]:[i]);
}

export function explain(p:Study,rank:number){
  const c=p.candidates.find(v=>v.rank===rank)??fail("Choose a tested layout.");
  const fix=forcing(p.constraints.map(row=>row.map(r=>!r)),p.sources.map((_,j)=>p.request.broadcast.includes(j)),c.assignment);
  const failed=p.candidates.filter(v=>v.status==="miss");
  const evidence=cover(p.request.loads.length+1,failed.map(v=>v.runs.reduce((mask,r)=>r.normal.pass&&r.fine.pass?mask:mask|(1<<r.load),0)));
  const other=p.candidates.filter(q=>q.status==="pass");
  const swap=c.status!=="pass"?other:failed;
  const nearest=swap.map(v=>({rank:v.rank,changes:different(c,v)})).sort((l,r)=>l.changes.length-r.changes.length)[0];
  const permitted=c.status==="pass"?cover(c.assignment.length,failed.map(v=>different(c,v).reduce((m,i)=>m|(1<<i),0))):undefined;
  return {fix,evidence,observed:failed.length,...(nearest?{nearest}:{}),...(permitted?{excludeMisses:permitted}:{})};
}
