import type {Assembly} from "../assemble";
import {evaluate,type Result,type Settings} from "../evaluate";
import {BOUNDS,fail,type Book} from "../format";
import {prepare,type Prepared,type Request} from "./compile";

export type Status="pass"|"miss"|"unchecked"|"invalid";
export type Check={
  pass:boolean; tests:number; misses:number; negative:number; capacity:number; warnings:number;
  value?:number; time?:number; unit?:string; issue?:string;
};
export type Trial={load:number;normal:Check;fine:Check};
export type Candidate={
  rank:number;assignment:number[];status:Status;runs:Trial[];
  tested:number;misses:number;objective?:number;worst?:number;issue?:string;
};
export type Summary={
  total:number;sampled:number;complete:boolean;passes:number;failures:number;invalid:number;unchecked:number;
  best:number|null;work:number;capped:boolean;next:number|null;
};

export function summarize(r:Result,j?:number):Check{
  const reading=j===undefined?undefined:r.readings[j];
  if(j!==undefined&&!reading)fail("The selected measurement changed.");
  const first=r.readings.find(v=>v.pass===false);
  const time=r.timing?.find(t=>t.status!=="pass");
  const resource=r.demands.find(d=>!d.fits);
  const warnings=r.run.problems.filter(v=>v.severity==="warning");
  const issue=first?first.name+" · "+first.variable:time?"Timing check failed":
    r.negatives.length?"Negative stock · "+r.negatives[0].path:
    resource?"Resource shortage · "+resource.id:warnings[0]?.message;
  const misses=r.tested-r.passed;
  const capacity=r.demands.filter(d=>!d.fits).length;
  return {pass:!misses&&!r.negatives.length&&!capacity&&!warnings.length,
    tests:r.tested,misses,negative:r.negatives.length,capacity,warnings:warnings.length,
    ...(reading?{value:reading.value,unit:reading.unit,...(reading.at===undefined?{}:{time:reading.at})}:{}),
    ...(issue?{issue:issue.slice(0,220)}:{})};
}

export function check(assembly:Assembly,request:Request,load:Settings,j:number):Trial{
  const point=request.objective?.reading;
  const normal=summarize(evaluate(assembly,load),point);
  const fine=summarize(evaluate(assembly,load,true),point);
  return {load:j,normal,fine};
}

function entry(plan:Prepared,rank:number):Candidate{
  const {a,matches,request}=plan;
  const {objective,loads}=request;
  const assignment=rank===-1?[]:matches.layout(rank);
  const runs:Trial[]=[];
  let misses=0,tested=0,issue:string|undefined,worst:number|undefined;
  let bound:number|undefined;
  try{
    const system=rank===-1?a:plan.build(rank);
    for(const [load,values] of [{},...loads].entries()){
      const row=check(system,request,values,load);
      runs.push(row);
      for(const result of [row.normal,row.fine]){
        tested+=result.tests;
        misses+=result.misses+result.negative+result.capacity+result.warnings;
        if(!result.pass&&!issue)issue=result.issue??"One of the checks failed.";
        if(result.value!==undefined&&(bound===undefined||
            (objective?.direction==="max"?result.value<bound:result.value>bound))){
          bound=result.value;
          worst=load;
        }
      }
    }
  }catch(error){
    return {rank,assignment,runs,status:"invalid",tested,misses,issue:
      (error instanceof Error?error.message:"The simulation did not complete.").slice(0,220)};
  }
  // A successful numerical run alone is not evidence of meeting a requirement.
  const status=misses?"miss":tested?"pass":"unchecked";
  return {rank,assignment,runs,tested,misses,status,...(issue?{issue}:{}),
    ...(bound===undefined?{}:{objective:bound,worst})};
}

export function orderBy(request:Request){
  const sign=request.objective?.direction==="max"?-1:1;
  const score={pass:0,miss:1,unchecked:2,invalid:3};
  return (a:Candidate,b:Candidate)=>score[a.status]-score[b.status]||a.misses-b.misses||
    sign*((a.objective??0)-(b.objective??0))||a.rank-b.rank;
}

/** Spread a limited run over the complete rank space. The largest possible
 * multiplication is 12^12 times 127, well below Number.MAX_SAFE_INTEGER. */
export function choose(total:number,n:number){
  return Array.from({length:n},(_,i)=>n===1?0:Math.floor(i*(total-1)/(n-1)));
}

export function planStudy(a:Assembly,request:unknown){
  const plan=prepare(a,request);
  const {total}=plan.matches;
  const {time}=a.book;
  const samples=Math.round((time.stop-time.start)/time.dt)+1;
  const each=3*(a.work+samples*plan.targets.length)*(plan.request.loads.length+1);
  const cost=Math.floor(BOUNDS.studyWork/each)-1;
  const {start}=plan.request;
  if(start!==undefined&&start>=total&&start!==0)fail("Choose a start rank within this search space.");
  const requested=Math.min(total-(start??0),plan.request.limit);
  const sampled=Math.max(0,Math.min(requested,cost));
  if(total&&!sampled)fail("Reduce the simulation length or load cases to check a layout at both step sizes.");
  const ranks=start===undefined?choose(total,sampled):Array.from({length:sampled},(_,i)=>start+i);
  const summary={total,sampled,complete:sampled===total,work:sampled?(sampled+1)*each:0,
    capped:sampled<requested,next:start!==undefined&&start+sampled<total?start+sampled:null};
  return {plan,ranks,summary};
}

export function compute(a:Assembly,request:unknown,progress?:(done:number,total:number)=>void){
  const {plan,ranks,summary}=planStudy(a,request);
  const {matches,request:q,sources,targets,constraints}=plan;
  const original=summary.sampled?entry(plan,-1):null;
  const candidates=ranks.map((r,i)=>{
    const row=entry(plan,r);
    progress?.(i+1,ranks.length);
    return row;
  });
  candidates.sort(orderBy(q));
  const count=(key:Status)=>candidates.filter(c=>c.status===key).length;
  const best=candidates.find(c=>c.status==="pass")?.rank??null;
  const details:Summary={...summary,passes:count("pass"),failures:count("miss"),
    invalid:count("invalid"),unchecked:count("unchecked"),best};
  return {request:q,sources,targets,constraints,support:matches.support,shortage:matches.shortage,
    summary:details,original,candidates};
}
export type Study=ReturnType<typeof compute>;

export function materialize(a:Assembly,request:Request,rank:number):Book{
  const plan=prepare(a,request);
  return plan.build(rank).book;
}
