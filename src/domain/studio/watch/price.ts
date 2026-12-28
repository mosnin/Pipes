import { check, type Result } from "./check";
import { fail } from "../format";
import { type Plant, type Instrument, type View, type Bounds, limits, viewOf, instrumentId, validateView, signalsOf } from "./plant";

export type Option=Instrument&{cost:number};
export type Trial={mask:number;cost:number;positions?:number;status:Result["status"];reason?:string;memory?:number;worst?:number};
export type Design={
  status:"minimum"|"feasible"|"impossible"|"unknown";selected?:Trial;tests:Trial[];total:number;
  lower:number|null;otherTies:number;tiesComplete:boolean;units:number;reason?:string
};
export const cap={cases:256,work:24_000_000};
const count=(v:number)=>v.toString(2).replaceAll("0","").length;

export function addView(fixed:View,options:Option[],mask:number){
  return viewOf([...signalsOf(fixed),...options.filter((_,i)=>mask&(1<<i))]);
}
export function selectOptions(options:Option[],mask:number){
  return options.filter((_,i)=>mask&(1<<i));
}

/** Minimize an integer cost over explicitly nominated sensors. No cost
 * estimates are inferred from a machine graph. Stop once all ties at
 * the best price have been examined. A budget cut or inconclusive result
 * below the best known price leaves a real optimality gap. */
export function price(p:Plant,fixed:View,options:Option[],budget=cap,bounds:Bounds=limits):Design {
  if(options.length>10)fail("Compare up to ten optional readings at once.");
  if(options.some(o=>!Number.isSafeInteger(o.cost)||o.cost<0||o.cost>1000000))
    fail("Use whole reading costs from zero to 1,000,000.");
  const both=[...signalsOf(fixed),...options].map(instrumentId);
  if(new Set(both).size!==both.length)fail("A reading can be either fixed or optional, once.");
  const total=1<<options.length;
  validateView(p,addView(fixed,options,total-1));
  const order=Array.from({length:total},(_,mask)=>({
    mask,cost:selectOptions(options,mask).reduce((sum,j)=>sum+j.cost,0)
  })).sort((a,b)=>a.cost-b.cost||count(a.mask)-count(b.mask)||a.mask-b.mask);
  const tests:Trial[]=[];
  let units=0,selected:Trial|undefined,gap:number|undefined,reason:string|undefined;
  for(const item of order){
    if(selected&&item.cost>selected.cost)break;
    const left=budget.work-units;
    if(tests.length>=budget.cases||left<1){
      gap??=item.cost;
      reason=left<1?"planning work":"configuration count";
      break;
    }
    // Divide the remaining units across the three independent passes.
    const allowance=Math.max(1,Math.floor(left/3));
    const x=check(p,addView(fixed,options,item.mask),{...bounds,work:Math.min(bounds.work,allowance),
      solveWork:Math.min(bounds.solveWork,allowance),verifyWork:Math.min(bounds.verifyWork,allowance)});
    const trial:Trial={...item,status:x.status};
    if(x.status==="unknown"){
      gap??=item.cost;
      trial.reason=x.reason;
      reason??=x.reason;
      // An early termination has no complete meter. Charge the full
      // permitted search to prevent many failed candidates bypassing the cap.
      units+=Math.min(left,allowance*3);
    }else{
      units+=Math.max(1,x.units);
      trial.positions=x.arena.nodes.length;
      if(x.status==="ready"){
        trial.memory=x.device.memory.length;
        trial.worst=x.review.worst;
        selected??=trial;
      }
    }
    tests.push(trial);
  }
  const lower=gap??selected?.cost??null;
  const status=selected?(lower===selected.cost?"minimum":"feasible"):gap!==undefined?"unknown":"impossible";
  return {status,selected,tests,total,lower,otherTies:Math.max(0,tests.filter(t=>t.status==="ready").length-1),
    tiesComplete:!!selected&&!reason,units,reason};
}
