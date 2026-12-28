import type {Index} from "../model";
import {fail} from "../../format";
import {interval,type Coverage} from "./confidence";
import {checkClocks,type Receipt,type Totals} from "../../../../../integrations/fabric1/clocks.mjs";

const hr=3_600_000;

function clock(n:number,ms:number,baseline:number,tests:number,coverage:Coverage,
  later:number,elapsed:number){
  const hours=ms/hr,heldHours=elapsed/hr;
  const band=interval(n,hours,tests,coverage);
  const {low,rate,high}=band;
  const finding=high===null?"unobserved":baseline<low?"higher":baseline>high?"lower":"compatible";
  // A zero observed count is meaningful but is never an automatic
  // replacement with zero risk (or an infinitely slow repair).
  const keep=rate===null?"unobserved":!n?"no events":rate>10000||rate<1e-8?"range":null;
  const candidate=keep?baseline:rate!;
  const impossible=baseline===0&&later>0;
  // Compare held-out point-process log likelihoods, including exposure
  // right up to the end. A zero-rate model assigns zero probability to
  // even one observed event. Do not emit an infinite JSON number.
  const gain=impossible||!elapsed?null:
    (later?later*Math.log(candidate/baseline):0)-(candidate-baseline)*heldHours;
  const validation=!elapsed?"unobserved":impossible?(candidate>0?"baseline impossible":"both impossible"):
    gain===0?"same":gain!>0?"candidate":"baseline";
  return {n,hours,baseline,...band,finding,candidate,keep,later,heldHours,gain,validation} as const;
}
export type Estimate=ReturnType<typeof clock>;

function group(index:Index,evidence:Receipt,k:number,coverage:Coverage){
  const [up,q,working,gap,failures,repairs]=evidence.fit[k];
  const [healthy,queued,active,missing,faults,fixes]=evidence.test[k];
  const {id,failPerHour,repairPerHour}=index.groups[k];
  const tests=index.slots*2;
  return {id,members:index.sizes[k],waiting:q/hr,unknown:gap/hr,
    heldWaiting:queued/hr,heldUnknown:missing/hr,
    failures:clock(failures,up,failPerHour,tests,coverage,faults,healthy),
    repairs:clock(repairs,working,repairPerHour,tests,coverage,fixes,active)};
}

function totals(rows:Totals[]){
  const add=(n:number)=>rows.reduce((s,row)=>s+row[n],0);
  const up=add(0),waiting=add(1),active=add(2),gap=add(3);
  return {up:up/hr,waiting:waiting/hr,active:active/hr,gap:gap/hr,
    observed:1-gap/(up+waiting+active+gap),failures:add(4),repairs:add(5)};
}

export async function reviewRates(index:Index,request:string,input:unknown,coverage:Coverage=.95){
  let evidence:Receipt;
  try{evidence=await checkClocks(input,request);}
  catch(e){fail(e instanceof Error?e.message:"Choose an exposure report.");}
  if(evidence.sizes.length!==index.slots||evidence.sizes.some((n,i)=>n!==index.sizes[i]))
    fail("Match the repair groups and their sizes.");
  const groups=index.groups.map((_,i)=>group(index,evidence,i,coverage));
  const updated=groups.map(({failures,repairs},k)=>({
    ...index.groups[k],failPerHour:failures.candidate,repairPerHour:repairs.candidate}));
  const candidate={...index.model,groups:updated};
  const clocks=groups.flatMap(g=>[g.failures,g.repairs]);
  const changed=clocks.filter(c=>c.candidate!==c.baseline);
  const partial=changed.some(c=>c.validation==="unobserved");
  const zero=clocks.some(c=>c.validation==="both impossible");
  const rejected=clocks.some(c=>c.validation==="baseline impossible");
  const gain=zero||rejected||partial||!changed.length?null:changed.reduce((s,v)=>s+v.gain!,0);
  const validation=zero?"both impossible":!changed.length?"unchanged":partial?"incomplete":
    rejected?"baseline impossible":gain===0?"same":gain!>0?"candidate":"baseline";
  const suspect=clocks.filter(c=>c.finding==="higher"||c.finding==="lower").length;
  const summary={reference:evidence.reference,request,coverage,clocks:clocks.length,
    changed:changed.length,retained:clocks.filter(c=>!!c.keep).length,flagged:suspect,
    gain,validation,fit:totals(evidence.fit),test:totals(evidence.test),basis:evidence.basis,
    peak:evidence.peak,coincident:evidence.coincident,observedCrews:evidence.crews,
    external_action_authorized:false} as const;
  return {summary,groups,candidate,evidence};
}
export type RateStudy=Awaited<ReturnType<typeof reviewRates>>;
