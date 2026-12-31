import type {Report} from "./review";

/** Only positional numerical evidence. No receipt or source identifier,
 * descriptions, paths, units, scenario names, formulas or deployable patch. */
export function metrics(r:Report){
  const f=r.refined,steps=r.steps;
  const t=r.trial;
  return {
    format:"fabric1.sensitivity-metrics.v1" as const,status:"hold" as const,external_action_authorized:false,
    copies:r.selected.copies,whole:r.selected.integer,
    dt:r.original.dt,value:r.reading,slope:r.selected.slope,ties:r.original.ties,cautions:r.original.notices.length,
    half:f?{value:f.value,slope:f.slope,ties:f.ties,cautions:f.notices.length}:null,
    initial:[steps.initialPositive,steps.initialNegative],
    bins:steps.windows.map(w=>[w.lo,w.hi,w.positive,w.negative]),
    probes:r.check.pairs.map(p=>[p.delta,p.lower,p.upper,Number(p.moved)]),
    probe_status:r.check.status,
    trial:t?{planned:t.planned,delta:t.change,estimate:t.forecast,complete:!!r.draft,
      cases:t.cases.map(c=>[c.before,c.after,c.previous,c.passed,c.tested,c.lost,c.met,Number(!!c.issue)])}:null
  };
}
