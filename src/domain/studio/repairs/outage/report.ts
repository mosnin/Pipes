import {fail} from "../../format";
import type {Study} from "../forecast";
import type {Proof} from "../advice";
import {workload,distribution,type Curve,type Distribution} from "./distribution";
import {budgetCurve,sealOutage,type OutageBody} from "../../../../../integrations/fabric1/outages.mjs";

type Identity=Pick<Proof,"ref"|"source"|"digest">;
type Request={rule?:string;degree?:number};
export type Review=ReturnType<typeof prepare>;
export const readable=(n:number)=>Math.round(n*1e12)/1e12;

export function prepare(r:Study,query:Request){
  const {degree=8,rule="responsive"}=query;
  const fixed=r.index.policies.findIndex(q=>q.id===rule);
  if(fixed<0&&rule!=="responsive")fail("Choose responsive or one of the supplied priority rules.");
  const plan=workload(r,degree,fixed);
  const {bytes,work,K,within}=plan;
  const quote={bytes,work,terms:K+1,within,rule,degree:r.index.model.reviews===1?K:degree,
    horizon:r.index.model.hours*60,periods:r.index.model.reviews,crews:r.index.model.crews,
    states:r.index.states,truncation:plan.truncation};
  return {quote,plan};
}

function body(r:Study,ids:Identity,distribution:Distribution,curve:Curve):OutageBody{
  const {step}=curve;
  const model=r.index.model;
  const horizon=model.hours*60*(step/model.reviews);
  const trace=distribution.rule==="responsive"?r.primary:r.fixed.find(t=>t.id===distribution.rule)!;
  // The enclosure accounts for clock truncation and measured projection
  // residuals. Include a numerical comparison margin in addition. This
  // margin is not an interval-arithmetic proof of floating point execution.
  const error=Math.min(1,Math.ceil((curve.bound+1e-9)*1e12)/1e12);
  let last=1;
  const coefficients=curve.coefficients.map((row,j)=>row.map((value,i)=>{
    if(j>0&&i===0)return last;
    last=Math.max(0,Math.min(last,readable(value)));
    return last;
  }));
  return {format:"fabric1.outage.v1",source:ids.source,request:ids.ref,policy:ids.digest,rule:distribution.rule,
    inspections:step,degree:distribution.degree,states:r.index.states,crews:model.crews,horizon,
    mean:Math.min(horizon,Math.max(0,readable(trace.clock[step].minutes))),error,coefficients,
    external_action_authorized:false};
}

export async function exposure(r:Study,ids:Identity,review:Review){
  const result=distribution(r,review.plan);
  const {truncation,spacingError,maxDifference}=result;
  const states=result.history.map(curve=>body(r,ids,result,curve));
  const last=states.at(-1)!;
  const record=await sealOutage(last);
  const checks={truncation,spacingError,maxDifference,
    residual:result.final.error,massError:Math.max(...result.history.map(c=>c.massError))};
  return {record,states,checks,quote:review.quote};
}
export type Result=Awaited<ReturnType<typeof exposure>>;
export type Target={budget:number;allowed:number;level:number};

export function summarize(file:OutageBody,requested:Target){
  const {budget,allowed,level}=requested;
  const analysis=budgetCurve(file);
  const risk=analysis.risk(Math.min(budget,file.horizon),allowed);
  const tail=analysis.tail(level);
  return {risk:{...risk,budget},tail,mean:file.mean,uninterrupted:analysis.uninterrupted,
    entirelyDown:analysis.entirelyDown,integral:analysis.area};
}
