import type {Receipt} from "./record";

/** Local, opt-in comparison of numerical results only. No workspace
 * identity, source, raw settings, schedules or free text. */
export function metrics(receipt:Receipt){
  const {plan,search,checks}=receipt;
  return {format:"fabric1.continuous-metrics.v1",duration:String(plan.duration),
    outputs:checks.map(c=>[
      c.target.lo===undefined?null:String(c.target.lo),c.target.hi===undefined?null:String(c.target.hi),
      c.low,c.trough.atMost,c.peak.atLeast,c.high,
      c.firstPossible,c.firstViolation?.i??null,c.open,
      c.tail.extension?.low??null,c.tail.extension?.high??null,
      Number(c.trough.outside)+2*Number(c.peak.outside)
    ]),
    passes:search.passes.map(p=>[p.intervals,p.open,p.work,p.earliest?.cells??null])
  };
}
