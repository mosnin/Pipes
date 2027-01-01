import type {Assessment} from "./study";

/** Anonymous numerical comparison. No model, condition names, free text,
 * observation histories, source identifiers, or automatic upload. */
export function metrics({record:r,problem:p,plan,decision:d}:Assessment){
  return {format:"fabric1.choice-metrics.v1",conditions:r.conditions,options:r.options,
    open:r.open,checks:r.checks,states:r.search.states,operations:r.search.operations,
    limit:p.regret,wait:plan.max_wait,fixed:r.fixed?.worst??null,lower:d.floor,
    frontier:r.points.map(s=>[s.wait,s.worst]),
    ledger:d.ledger.map(l=>[l.regret,l.fee,l.wait,l.history.length])};
}
