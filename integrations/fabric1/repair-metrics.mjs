// Numeric export for a separate, explicitly invoked tracker. Only the
// audience-approved fields below cross that boundary. References are
// checked here, then left out of the exported file.
import {outageReport} from "./outages.mjs";
import {checkClocks} from "./clocks.mjs";
const check=condition=>{if(!condition)throw Error("invalid_repair_metrics");};
const format="fabric1.repair-metrics.v1";
const rate=x=>Number.isFinite(x)&&x>=1e-8&&x<=1e4;
const isList=(v,n)=>Array.isArray(v)&&v.length===n;

export async function outageMetrics(curves,expected,target){
  check(Array.isArray(curves)&&curves.length>0&&curves.length<=10&&isList(expected,curves.length));
  const items=structuredClone(curves),refs=expected.slice();
  const {horizon,states,inspections,source}=items[0];
  const {budget,allowed,level}=target;
  // 0 is the responsive rule. Other labels are assigned on first
  // appearance, so the only string identifiers stay with the reviewer.
  const rules=new Map([["responsive",0]]),plans=new Map(),seen=new Set(),rows=[];
  for(const [i,record] of items.entries()){
    const curve=await outageReport(record,refs[i]);
    curve.risk(budget,allowed);
    curve.tail(level);
    check(record.source===source&&record.horizon===horizon&&record.inspections===inspections&&
      record.states===states&&horizon>=1);
    const {crews,rule,degree,mean,error,coefficients,request,policy}=record;
    if(!rules.has(rule))rules.set(rule,rules.size);
    const priority=rules.get(rule);
    check(priority<=8);
    const key=[crews,priority,degree].join("/");
    check(!seen.has(key));
    seen.add(key);
    const pair=request+"."+policy;
    check(!plans.has(crews)||plans.get(crews)===pair);
    if(!plans.has(crews))check(!Array.from(plans.values()).includes(pair));
    plans.set(crews,pair);
    rows.push({crews,priority,degree,mean,error,coefficients});
  }
  return {format,kind:"outage",basis:"model",horizon,inspections,states,budget,allowed,level,rows,
    external_action_authorized:false};
}

export async function rateMetrics(totals,expected,groups,coverage=.95){
  check([.9,.95,.99].includes(coverage)&&Array.isArray(groups));
  const baseline=Array.from(groups,({failPerHour:f,repairPerHour:r})=>{
    check((f===0||rate(f))&&rate(r));
    return [f,r];
  });
  const data=await checkClocks(structuredClone(totals),expected);
  const {basis,crews,duration,split,peak,sizes,coincident,changes,fit,test}=data;
  check(baseline.length===sizes.length);
  return {format,kind:"rates",basis,crews,duration,split,peak,sizes,coincident,changes,fit,test,
    baseline,coverage,external_action_authorized:false};
}
