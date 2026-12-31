import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {decimal} from "../invariance/fraction";
import {releaseId} from "../release";
import {solve,type Check} from "./solver";
import {budget,complexity,project} from "./model";

export const maxBytes=6*1024*1024;

async function summary(c:Check){
  const {points,cells,...finding}=c;
  const trace=await sha256Hex(canonicalJson({points,cells}));
  return {...finding,trace};
}

// Keep both the exact evidence and the identifiers of the full
// envelopes in the compact receipt. The workspace supplies the source.
export async function certify(a:Assembly,request:unknown,refinements=0,maxGap?:number){
  if(maxGap!==undefined&&(!Number.isFinite(maxGap)||maxGap<=0||!refinements))
    fail("Choose a positive time tolerance with at least one refinement.");
  if(!Number.isInteger(refinements)||refinements<0||refinements>10)
    fail("Choose from 0 through 10 extra refinement passes.");
  const source=await releaseId(a.book),m=project(a,request);
  const start=m.plan.intervals,ceiling=2*budget,passes=[];
  let review=solve(m),total=0;
  let stop:"resolved"|"requested"|"grid"|"budget"|"tolerance";
  for(;;){
    const {intervals}=review.plan;
    total+=review.work.total;
    passes.push({intervals,status:review.status,work:review.work.total,earliest:review.earliest,
      open:review.checks.reduce((n,c)=>n+c.open,0)});
    if(review.status==="safe"||(!maxGap&&review.status==="violation")){stop="resolved";break;}
    if(maxGap&&review.earliest?.cells!=null&&
      decimal(review.plan.duration).times(decimal(review.earliest.cells)).cmp(decimal(maxGap).times(decimal(intervals)))<=0){
      stop="tolerance";break;
    }
    if(passes.length>refinements){stop="requested";break;}
    if(intervals>=4096){stop="grid";break;}
    const next=complexity(m.states.length,m.probes.length,m.columns.length,m.channelIds.length,2*intervals);
    if(next.total>budget||total+next.total>ceiling){stop="budget";break;}
    review=solve(project(a,{...m.plan,intervals:2*intervals}));
  }
  const checks=await Promise.all(review.checks.map(summary));
  const proof={...review,checks,source,search:{start,refinements,maxGap,ceiling,total,stop,passes}};
  const text=canonicalJson(proof);
  if(new TextEncoder().encode(text).length>maxBytes-180)
    fail("This review exceeds 6 MiB. Split the target list.");
  const expected="fcont_"+await sha256Hex(text);
  return {review,receipt:{...proof,expected}};
}
export type Certified=Awaited<ReturnType<typeof certify>>;
export type Receipt=Certified["receipt"];

export async function verify(a:Assembly,serialized:string){
  if(serialized.length>maxBytes||new TextEncoder().encode(serialized).length>maxBytes)
    fail("Choose a continuous review up to 6 MiB.");
  let file;
  try{file=JSON.parse(serialized);}
  catch{fail("Choose an exported continuous review.");}
  if(file?.version!=="fabric1.reach.1"||typeof file.expected!=="string"||!/^fcont_[0-9a-f]{64}$/.test(file.expected))
    fail("Choose an exported continuous review.");
  if(file.source!==await releaseId(a.book))fail("Open the same system revision before replay.");
  // Never accept imported results or schedules as solver inputs.
  const fresh=await certify(a,{...file.plan,intervals:file.search?.start},file.search?.refinements,file.search?.maxGap);
  const value=serialized.trim();
  if(file.expected!==fresh.receipt.expected||
    (value!==JSON.stringify(fresh.receipt)&&value!==JSON.stringify(fresh.receipt,null,2)))
    fail("Continuous review does not match a fresh calculation.");
  return fresh;
}
