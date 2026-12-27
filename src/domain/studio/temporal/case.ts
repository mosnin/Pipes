import { canonicalJson } from "@/domain/runs/version";
import { assemble, type Assembly } from "../assemble";
import { evaluate } from "../evaluate";
import { generateSchedules } from "../schedules/family";
import { evaluateOrder } from "../schedules/run";
import { fail } from "../format";
import { lookupPair } from "../resolution";
import { runStress } from "../resilience/run";
import { materialize, type Study } from "../study";
import { timingRecord, type TimingRecord } from "./summary";

export function timingCounts(rows:TimingRecord[]) {
  return {
    contracts:rows.length, passed:rows.filter(r=>r[0]==="pass").length,
    activations:rows.reduce((sum,r)=>sum+r[2],0), missed:rows.reduce((sum,r)=>sum+r[3],0),
    inactive:rows.reduce((sum,r)=>sum+r[6],0),
    first:rows.findIndex(r=>r[0]!=="pass")
  };
}

/** Rerun one exact clock, variant and disturbance. A case receipt stores
 * small summaries. Require those to match before showing reconstructed
 * samples. This does not establish replay of the other cases. */
export function replayTimedCase(a:Assembly,data:Study,index:number) {
  const item=data.trials[index];
  if (!item || !item.timing || item.error) fail("Choose a completed case with timing checks.");
  const variant=data.candidates[item.candidate] ?? fail("Unknown design.");
  const model=item.candidate || variant.schedule ? assemble(materialize(a,variant)) : a;
  const {phase,index:condition}=lookupPair(data,item);
  const settings=data.spec[phase][condition];
  if (!settings) fail("Missing operating condition.");
  const fine=item.phase==="finer", {resilience,exercise}=data.spec;
  const order=data.spec.schedules ? generateSchedules(a,data.spec.schedules).orders[condition]?.exercise : undefined;
  if(data.spec.schedules && !order) fail("Missing generated schedule.");
  const result=order ? evaluateOrder(model,order,fine) : resilience ?
    runStress(model,resilience,settings,resilience[phase][condition],fine,exercise).result :
    evaluate(model,settings,fine,false,exercise);
  if (!result.timing || result.run.times.length!==item.samples ||
      canonicalJson(result.timing.map(timingRecord))!==canonicalJson(item.timing))
    fail("The timing summaries did not reproduce. Review the recorded study.");
  return {model,result,phase,condition,fine,candidate:item.candidate};
}
