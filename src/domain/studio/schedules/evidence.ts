import type { Assembly } from "../assemble";
import { fail, type Command } from "../format";
import { scenario } from "../scenario";
import type { Study } from "../study";
import { generateSchedules } from "./family";

/** Export only ordinals, counts and clocks. Store each stream batch once.
 * Reconstruct the product and every timed command on the importer side.
 * Conditional triggers remain opaque, with actual outcomes in the log. */
export function scheduleEvidence(a:Assembly,data:Study) {
  const s=data.spec.schedules??fail("Missing schedule plan.");
  const report=data.schedules??fail("Missing order results.");
  const family=generateSchedules(a,s);
  const network=a.network??fail("Missing state graph.");
  const {start,stop}=a.book.time;
  const actions=new Map(network.actions.map((t,i)=>[t.id,i]));
  const command=(c:Command)=>[actions.get(c.event)??fail("Unknown scheduled action."),c.expect==="fire"?1:c.expect==="block"?0:-1];
  const lead=s.ambient?scenario(a,s.ambient).commands.map(c=>[...command(c),"at" in c?c.at:null]):[];
  const period=family.orders[0].exercise.period;
  const streams=s.lanes.map(({source,batch},i)=>{
    const commands=scenario(a,source).commands;
    const time=(at:number)=>{
      const c=commands[at];
      return "at" in c?Math.round((c.at-start)/family.period):fail("Use timed stream commands.");
    };
    const n=s.prefix.filter(k=>k===i).length+s.slots-s.prefix.length;
    return {width:batch,batches:Array.from({length:n},(_,j)=>Array.from({length:batch},(_,k)=>{
      const at=j*batch+k;
      return [...command(commands[at]),time(at)-time(j*batch)+time(0)];
    }))};
  });
  const designs=report.designs.map(({verified,complete,states,passed,rules,deadlocks,first,returnWithin,longestGap,guards,passes,misses})=>
    ({verified,complete,states,passed,rules,deadlocks,first,returnWithin,longestGap,guards,passes,misses}));
  return {start,stop,period,slots:s.slots,prefix:s.prefix,spacing:Math.round(s.cadence/family.period),
    finer:data.spec.finer,eventLimit:data.spec.maxEventShift??a.book.time.dt,driftLimit:data.spec.maxDrift,lead,streams,designs,
    actions:actions.size,orders:report.orders,overlap:report.overlap,gains:report.gains,regressions:report.regressions,uncertain:report.uncertain};
}
