import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {adverse,mean,tolerance,checkMix,region,type Triple} from "./geometry";
import type {Workload} from "./trials";

export type Limits = {mix:Triple;shift:number;comparisons?:number};
export type Claim = Limits & {expected:string};
export const defaultLimits = ():Limits=>({mix:[70,20,10],shift:15});
export function assess(study:Workload,{mix,shift}:Limits) {
  checkMix(mix,shift);
  const {target,trials,paths}=study;
  let losses=0,gains=0;
  for(const p of paths)for(const x of p.cells){ losses+=x.losses;gains+=x.gains; }
  function frontier(side:"current"|"proposed"){
    const rows=paths.map(({path,cells})=>{
      const values=cells.map(c=>c[side]);
      const lower=values.map(c=>c.lower) as Triple;
      const point=values.map(c=>c.passed/trials) as Triple;
      const basis=mean(mix,lower),nominal=mean(mix,point);
      const worst=adverse(mix,lower,shift);
      const min=adverse(mix,point,shift);
      const limit=tolerance(mix,lower,target);
      const status=worst.rate>=target?"supported":min.rate<target?"miss":"uncertain";
      const cost=values.map(c=>c.spent/trials) as Triple;
      const success=mean(worst.weights,point);
      return {path,lower,point,basis,nominal,worst,min,limit,status,
        costPerSuccess:success>0?Math.round(mean(worst.weights,cost)/success):null};
    });
    const binding=rows.reduce((a,b)=>a.worst.rate<=b.worst.rate?a:b);
    const sample=rows.reduce((a,b)=>a.min.rate<=b.min.rate?a:b);
    const range=Math.min(...rows.map(r=>r.limit??-1));
    return {binding,sample,limit:range<0?null:range,
      supported:rows.filter(r=>r.status==="supported").length,
      missed:rows.filter(r=>r.status==="miss").length,
      nominal:Math.min(...rows.map(p=>p.basis)),rows,
      safe:region(rows.map(p=>p.lower),target),observed:region(rows.map(p=>p.point),target)};
  }
  const current=frontier("current"),proposed=frontier("proposed");
  const state=proposed.missed?"miss":proposed.supported!==paths.length?"uncertain":"supported";
  // Keep the ordinary holdout gate and require zero new paired losses in
  // every condition, including conditions outside the requested region.
  const verdict=study.original!=="review"?"previous_hold":losses?"regression":state!=="supported"?state:
    study.changed?"review":"unchanged";
  return {mix,shift,target,current,proposed,losses,gains,state,verdict,paths:paths.length};
}
export type Assessment=ReturnType<typeof assess>;
export type Frontier=Assessment["proposed"];

export function compact(result:Assessment){
  function boundary(f:Frontier){
    const {path,worst}=f.binding;
    return {path,atCenter:f.nominal,least:worst.rate,mix:worst.weights,shiftLimit:f.limit,
      supported:f.supported,missed:f.missed};
  }
  const {target,verdict,state,gains,losses,paths}=result;
  return {target,verdict,state,gains,losses,paths,current:boundary(result.current),proposed:boundary(result.proposed)};
}

/** Bind the full paired record, source version and approved operating range.
 * Recompute all cells on the server before accepting a challenge. */
export async function evidence(study:Workload,limits:Limits) {
  if(limits.comparisons!==undefined&&limits.comparisons!==study.comparisons)
    throw new Error("Use the original number of comparisons.");
  const result=assess(study,limits);
  const {mix,shift}=limits;
  const summary=compact(result);
  const expected=await sha256Hex(canonicalJson({study,mix,shift,summary}));
  return {engine:study.engine,source:study.source,report:study.report,mix,shift,expected,
    seed:study.seed,trials:study.trials,cells:study.cells,...(study.comparisons?{comparisons:study.comparisons}:{}),...summary};
}
export type StressEvidence=Awaited<ReturnType<typeof evidence>>&{
  retest?:Pick<import("../evaluation").Evaluation,"seed"|"trials"|"objective">
};
export function decisionReceipt(proof:StressEvidence,
  version:Pick<import("../records").Version,"state"|"parent"|"stress">,
  report:import("../records").Report) {
  const {mix,shift,expected,report:id,verdict,comparisons}=proof;
  const {trials,seed,objective}=report.report;
  const origin=version.stress;
  const from=origin&&version.parent===origin.source?
    {version:version.parent,report:origin.report,expected:origin.expected}:undefined;
  return {...proof,versionState:version.state,schedule:{trials,seed,objective},...(from?{from}:{}),
    reason:describeDecision(verdict),perCell:proof.trials,
    ...(verdict==="review"?{proposal:{report:id,stress:{mix,shift,expected,...(comparisons?{comparisons}:{})}}}:{})};
}
export const describeDecision = (verdict:Assessment["verdict"])=>{
  switch(verdict){
    case "previous_hold":return "The scheduling evaluation is on hold.";
    case "regression":return "The proposed policy lost cases the current policy passed.";
    case "uncertain":return "The simulated rates meet the target. The lower bounds need more evidence.";
    case "miss":return "At least one path misses the target in the requested range.";
    case "review":return "Every path meets the target. The proposed change can be retested in a draft.";
    default:return "Every path meets the target. The search kept the current policy.";
  }
};
