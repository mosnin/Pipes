import { z } from "zod";
import { address, fail } from "../format";
import { decimal, zero } from "../invariance/fraction";
import type { Channel } from "./channels";
import type { Search } from "./search";

export const reading = z.strictObject({ value:z.number(), age:z.number().nonnegative() });
export const request = z.strictObject({
  control:address, readings:z.record(address, reading), hold:z.number().nonnegative()
});
export type Packet = z.output<typeof request>;

export function report(q:Channel, x:z.output<typeof reading>, life:number, hold:number) {
  const value=decimal(x.value);
  const remaining=decimal(life).minus(decimal(x.age));
  if (remaining.cmp(decimal(hold))<0) fail("Refresh " + q.path + " before this hold ends.");
  if (value.cmp(q.lo.minus(q.error))<0 || value.cmp(q.hi.plus(q.error))>0)
    fail("Reading outside the declared range and error at " + q.path + ".");
  const at=q.cuts.findIndex(c=>value.cmp(c)<=0);
  const index=at===-1?q.cuts.length:at;
  return {path:q.path, index, remaining};
}

// The same broadcast report must be used by every subscriber in one
// allocation. An individual controller receives only its own projection.
export function decide(s:Search, source:unknown) {
  const input=request.safeParse(source);
  if (!input.success) fail("Supply a control, finite readings with ages and a nonnegative hold.");
  const {control, readings, hold}=input.data;
  if (s.solution.status!=="optimal") fail("No policy exists for this signal set.");
  const q=s.controls.find(c=>c.path===control) ?? fail("Choose an installed control.");
  const channels=s.channels.filter(c=>s.trial.paths.includes(c.path) && c.seenBy.includes(control));
  if (Object.keys(readings).some(k=>!channels.some(c=>c.path===k)))
    fail("Use only this control's subscribed signals.");
  const reports=channels.map(c=>{
    if (!Object.hasOwn(readings,c.path)) fail("Read " + c.path + " before choosing this command.");
    return report(c,readings[c.path],s.plan.horizon,hold);
  });
  const key=reports.map(r=>r.index).join("")||"*";
  const i=s.matrix.rules.findIndex(r=>r.path===control && r.key===key);
  if (i<0) fail("This observation has no rule.");
  const remaining=reports.length ? reports.reduce((min,r)=>r.remaining.cmp(min)<0?r.remaining:min,reports[0].remaining) : undefined;
  const command=s.solution.answer.x[i];
  return {control, unit:q.unit, key, reports, hold, remaining, timeUnit:s.timeUnit,
    exact:command, decimal:s.decimal?.values[i], external_action_authorized:false as const};
}

export function broadcast(s:Search, readings:Packet["readings"], hold:number) {
  const active=s.channels.filter(c=>s.trial.paths.includes(c.path));
  if (Object.keys(readings).some(k=>!active.some(c=>c.path===k))) fail("Supply only purchased signals.");
  const commands=s.controls.map(q=>decide(s,{control:q.path,hold,readings:Object.fromEntries(
    active.filter(c=>c.seenBy.includes(q.path)).map(c=>[c.path,readings[c.path]])
  )}));
  const key="c"+active.map(c=>report(c,readings[c.path],s.plan.horizon,hold).index).join("");
  const cell=s.solution.cells.find(c=>c.key===key);
  if (!cell || commands.some((v,i)=>v.exact.cmp(cell.values[i]))) fail("The reports disagree with this rule.");
  const total=commands.reduce((c,v,i)=>c.plus(v.exact.times(s.matrix.costs[i])),zero);
  return { key, commands, total:total.plus(s.trial.fee), external_action_authorized:false as const };
}