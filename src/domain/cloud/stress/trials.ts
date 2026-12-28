import {seededUniform} from "@/domain/evals/estimators";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {routeModel,simulator,type Evaluation,type Scenario,type Settings,type Trial} from "../evaluation";
import {invalid,type Plan} from "../plan";
import {pathsOf} from "../paths";
import type {Report,Version} from "../records";
import {simultaneousLower} from "./binomial";
import {regimes} from "./geometry";

export const ENGINE="fabric1.operating-mix.v1";
const key=(p:Settings)=>[p.parallelism,p.attempts].join("/");
type Result=Pick<Trial,"reason"|"task"|"elapsedMs"|"costMicros">;
type Incident={seed:number;current:Result;proposed:Result};
type Side={passed:number;lower:number;p95Ms:number;spent:number;failures:{deadline:number;budget:number;failure:number}};
export type Cell={
  profile:Scenario["profile"];current:Side;proposed:Side;
  gains:number;losses:number;incident?:Incident;
};
export type Workload={
  engine:typeof ENGINE;model:string;source:string;report:string;
  target:number;seed:number;trials:number;cells:number;changed:boolean;comparisons?:number;
  current:Settings;proposed:Settings;
  original:"review"|"hold";paths:{path:number;cells:Cell[]}[];
};
type Source=Pick<Version,"plan"|"id">;

function digest(t:Trial):Result {
  return {reason:t.reason,...(t.task?{task:t.task}:{}),elapsedMs:t.elapsedMs,costMicros:t.costMicros};
}

/** Avoid reusing inputs from the scheduling search, its main holdout,
 * any branch-specific checks and the confirmation that refine will run.
 * Each seed is used exactly once per profile in its path. */
export function earlier(report:Evaluation,paths:number) {
  const used=new Set<number>();
  const count=2*report.trials+(paths>1?paths*Math.min(128,Math.max(48,report.trials)):0);
  for(const seed of [report.seed,(report.seed+0x9e3779b9)>>>0]){
    const random=seededUniform(seed);
    for(let i=0;i<count;i++)used.add(Math.floor(random()*0x100000000));
  }
  return used;
}

function summarize(rows:Trial[],lower:(n:number)=>number):Side{
  let passed=0,spent=0;
  const failures={deadline:0,budget:0,failure:0};
  for(const r of rows){
    if(r.reason==="passed")passed++;else failures[r.reason]++;
    spent+=r.costMicros;
  }
  const times=rows.map(r=>r.elapsedMs).sort((a,b)=>a-b);
  return {passed,lower:lower(passed),p95Ms:times[Math.ceil(times.length*.95)-1],spent,failures};
}

/** Fix both schedules before generating conditions. Pair the same task
 * draws across both policies and all three profiles. Keep every path,
 * including the rarest one, and never silently truncate a simulation. */
export async function challenge(source:Source,entry:Report,comparisons=1):Promise<Workload>{
  if(!Number.isInteger(comparisons)||comparisons<1||comparisons>64)invalid("Use one to 64 comparisons.");
  const {plan}=source;
  const r=entry.report;
  if(entry.version!==source.id||r.model!==routeModel(plan)||key(plan.policy)!==key(r.baseline))
    invalid("Use an evaluation of this exact system and scheduler.");
  const paths=pathsOf(plan);
  const changed=key(r.baseline)!==key(r.selected);
  const cells=paths.length*regimes.length*(changed?2:1);
  // Up to 2,359,296 task visits before retries, or 256 samples per
  // condition. Keep the count constant when policies coincide.
  const trials=Math.min(256,Math.floor(2_359_296/(6*paths.length*plan.tasks.length)));
  if(trials<96)invalid("Split the system into smaller studies.");
  const seed=parseInt((await sha256Hex(canonicalJson([ENGINE,plan,r.model,r.seed,r.trials,r.selected]))).slice(0,8),16);
  const used=earlier(r,paths.length);
  const rng=seededUniform(seed);
  const observations=()=>Array.from({length:trials},()=>{
    let n=Math.floor(rng()*0x100000000);
    while(used.has(n))n=Math.floor(rng()*0x100000000);
    used.add(n);
    return n;
  });
  const memo=new Map<number,number>();
  const lower=(k:number)=>{
    if(!memo.has(k))memo.set(k,simultaneousLower(trials,k,cells,comparisons));
    return memo.get(k)!;
  };
  const play=simulator(plan,paths);
  return {engine:ENGINE,source:source.id,report:entry.id,model:r.model,original:r.verdict==="review"?"review":"hold",seed,trials,cells,changed,
    ...(comparisons>1?{comparisons}:{}),
    current:r.baseline,proposed:r.selected,target:plan.policy.target,paths:paths.map((_,index)=>{
      const scenarios=observations();
      return {path:index+1,cells:regimes.map(profile=>{
        const current:Trial[]=[],proposed:Trial[]=[];
        let losses=0,gains=0,incident:Incident|undefined;
        for(const draw of scenarios){
          const input={seed:draw,profile};
          const a=play(r.baseline,input,index);
          const b=changed?play(r.selected,input,index):a;
          current.push(a);proposed.push(b);
          const loss=a.reason==="passed"&&b.reason!=="passed";
          if(loss)losses++;
          if(b.reason==="passed"&&a.reason!=="passed")gains++;
          if(b.reason!=="passed"&&(!incident||loss&&incident.current.reason!=="passed"))
            incident={seed:draw,current:digest(a),proposed:digest(b)};
        }
        const left=summarize(current,lower);
        return {profile,current:left,proposed:changed?summarize(proposed,lower):left,gains,losses,...(incident?{incident}:{})};
      })};
    })};
}

/** Re-run any returned incident by condition and path, without a new search. */
export function revisit(plan:Plan,study:Workload,path:number,input:Scenario){
  const play=simulator(plan);
  if(!Number.isInteger(path)||path<1||path>study.paths.length||!regimes.includes(input.profile))
    invalid("Choose a route and service condition from this study.");
  return {seed:input.seed,current:digest(play(study.current,input,path-1)),proposed:digest(play(study.proposed,input,path-1))};
}
