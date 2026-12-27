import type {Reservation} from "./draft";
import {invalid,type Plan} from "../plan";
import {turnSequence,gameOf} from "../turns";
import type {Project} from "../runtime";
import {lanes} from "./local";
import {checkCalendar} from "./solve";

/** A report fixes one decision. For unreported turns take the peak
 * still reachable after the observed prefix. A failed or paused job
 * does not count as a zero reading or release any real resource. */
export function readPool(plan:Plan,project:Project,pool:Reservation) {
  const {calendar}=pool;
  checkCalendar(calendar,pool.input.capacity);
  const slots=calendar.load.map((reserved,i)=>({
    slot:i+1,reserved,reported:0,active:0,recorded:0,possible:0
  }));
  const entries=calendar.rows.map(row=>{
    const task=plan.tasks.find(t=>t.id===row.id);
    const sequence=task&&turnSequence(plan,task);
    if(!sequence)invalid("This reservation no longer matches the task plan.");
    const {table,tasks}=sequence;
    const game=gameOf(table);
    const choices=tasks.map(t=>project.work[t.id]?.turn?.lane);
    const paths=row.orders.map(i=>lanes(game,i)).filter(path=>choices.every((c,t)=>c===undefined||path[t]===c));
    if(!paths.length)invalid("An observed turn is outside this reservation.");
    const observed=choices.map((c,t)=>{
      const slot=slots[row.start+t-1];
      const peak=Math.max(...paths.map(path=>row.amounts[path[t]]));
      if(peak>row.reserve[t])invalid("A remaining choice exceeds the local reservation.");
      slot.active++;slot.possible+=peak;
      if(c===undefined)return null;
      slot.reported++;slot.recorded+=row.amounts[c];
      return row.amounts[c];
    });
    return {id:row.id,start:row.start,remaining:paths.length,observed};
  });
  return {project:project.id,rev:project.rev,status:project.state,unit:pool.input.unit,capacity:pool.input.capacity,
    remaining:entries.reduce((n,e)=>n*BigInt(e.remaining),BigInt(1)).toString(),
    reported:slots.reduce((n,s)=>n+s.reported,0),turns:slots.reduce((n,s)=>n+s.active,0),
    recordedPeak:Math.max(...slots.map(s=>s.recorded)),possiblePeak:Math.max(...slots.map(s=>s.possible)),
    reserved:calendar.peak,slots,entries};
}
