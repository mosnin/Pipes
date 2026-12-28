// Portable, dependency-free budget calculator for a reviewed tail curve.
// Units are elapsed minutes and probabilities in [0,1]. No credentials,
// network requests, planner calls or deployment authority.
import {canonical} from "./assignment.mjs";
const check=value=>{if(!value)throw Error("invalid_outage_report");};
const finite=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const whole=(n,lo,hi)=>Number.isInteger(n)&&finite(n,lo,hi);
const clip=x=>Math.min(1,Math.max(0,x));
const hash=async value=>{
  const given=await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(value)));
  return "foc_"+Array.from(new Uint8Array(given),x=>x.toString(16).padStart(2,"0")).join("");
};
const fields="coefficients,crews,degree,error,external_action_authorized,format,horizon,inspections,mean,policy,request,rule,source,states";
function validate(v){
  check(v&&v.format==="fabric1.outage.v1"&&v.external_action_authorized===false);
  check(Object.keys(v).sort().join(",")===fields);
  const {inspections:n,degree,coefficients:y}=v;
  check(whole(n,1,48)&&whole(degree,0,n===1?144:12)&&
    whole(v.states,1,8192)&&whole(v.crews,1,192)&&finite(v.error,0,1)&&
    finite(v.horizon,1/49,525600)&&finite(v.mean,0,v.horizon));
  check(["source","request","policy","rule"].every(k=>typeof v[k]==="string")&&
    /^fs_[a-f0-9]{64}$/.test(v.source)&&/^frq_[a-f0-9]{64}$/.test(v.request)&&
    /^frp_[a-f0-9]{64}$/.test(v.policy)&&/^[a-zA-Z][a-zA-Z_0-9-]{0,39}$/.test(v.rule));
  check(Array.isArray(y)&&y.length===n);
  let last=1,area=0;
  for(let j=0;j<n;j++){
    const b=y[j];
    check(Array.isArray(b)&&b.length===degree+1);
    if(j>0)check(last===b[0]);
    for(const value of b){
      check(finite(value,0,last));
      area+=value;
      last=value;
    }
  }
  check(Math.abs(area/(n*(degree+1))-v.mean/v.horizon)<=v.error+1e-9);
}

// Stable positive interpolation, including curves with all mass at an endpoint.
function value(row,x){
  const length=row.length;
  if(x<=0)return row[0];
  if(x>=1)return row[length-1];
  const work=Float64Array.from(row);
  for(let j=length-1;j>0;j--)for(let i=0;i<j;i++)
    work[i]=work[i]*(1-x)+work[i+1]*x;
  return work[0];
}

// An antiderivative evaluated from the upper endpoint preserves very small
// positive losses when exceedance is rare.
function integral(row){
  const tail=Array(row.length+1).fill(0);
  for(let i=row.length-1;i>=0;i--)tail[i]=tail[i+1]+row[i]/row.length;
  return tail;
}
export function budgetCurve(input){
  validate(input);
  const {coefficients,inspections:n,horizon,error}=input;
  const bands=coefficients.map(v=>v.slice()),period=horizon/n;
  const integrals=bands.map(integral),later=Array(n).fill(0);
  for(let j=n-2;j>=0;j--)later[j]=later[j+1]+period*integrals[j+1][0];
  const locate=m=>Math.min(n-1,Math.floor(m/period));
  const survival=minutes=>{
    check(finite(minutes,0,horizon));
    if(minutes===horizon)return 0;
    const j=locate(minutes);
    return clip(value(bands[j],minutes/period-j));
  };
  const excess=minutes=>{
    if(minutes===horizon)return 0;
    const j=locate(minutes);
    return Math.max(0,Math.min(horizon-minutes,later[j]+period*value(integrals[j],minutes/period-j)));
  };
  const quantile=level=>{
    if(level<=0)return 0;
    if(level>1)return horizon;
    if(survival(0)<=1-level)return 0;
    // inf {t : P(D>t)<=1-level}. A mass at the horizon is legal.
    if(bands.at(-1).at(-1)>1-level)return horizon;
    let a=0,b=horizon;
    for(let i=0;i<56;i++){
      const m=(a+b)/2;
      if(survival(m)>1-level)a=m;else b=m;
    }
    return b;
  };
  function tail(level){
    check(finite(level,.001,.999999));
    const minutes=quantile(level);
    // Expected shortfall is the average of the worst (1-level) fraction,
    // including the required portion of any point mass at the quantile.
    const worst=Math.min(horizon,minutes+excess(minutes)/(1-level));
    const worstError=horizon*error/(1-level);
    return {level,minutes,from:quantile(level-error),to:quantile(level+error),
      worst,low:Math.max(0,worst-worstError),high:Math.min(horizon,worst+worstError)};
  }
  function risk(budget,allowed){
    check(finite(allowed,0,1));
    const chance=survival(budget),above=excess(budget);
    const low=clip(chance-error),high=budget===horizon?0:clip(chance+error);
    const excessError=(horizon-budget)*error;
    return {budget,allowed,chance,low,high,
      status:low>allowed?"over":high<=allowed?"within":"unresolved",
      above,aboveLow:Math.max(0,above-excessError),aboveHigh:Math.min(horizon-budget,above+excessError),
      conditional:low>0?Math.min(horizon,budget+above/chance):null,
      external_action_authorized:false};
  }
  return Object.freeze({horizon,period,risk,tail,survival,uninterrupted:1-bands[0][0],
    entirelyDown:bands.at(-1).at(-1),area:later[0]+period*integrals[0][0]});
}
export async function sealOutage(body){
  validate(body);
  const file=structuredClone(body);
  return {...file,reference:await hash(file)};
}
export async function outageReport(document,expected){
  check(typeof expected==="string"&&/^foc_[a-f0-9]{64}$/.test(expected)&&document?.reference===expected);
  const {reference,...body}=document;
  validate(body);
  const copy=structuredClone(body);
  check(reference===await hash(copy));
  return Object.freeze({reference,source:copy.source,policy:copy.policy,rule:copy.rule,
    external_action_authorized:false,...budgetCurve(copy)});
}
