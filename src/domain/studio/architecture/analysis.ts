import type { Synthesis, Architecture } from "./space";
import type { Trial } from "../study";

export function riskReading(row:Trial,change?:Architecture,limit?:number) {
  if(change?.risk===undefined || row.error) return row;
  const value=change.risk;
  if(limit!==undefined) {
    row.tested++;
    if(value>limit) {
      row.breaches.push(row.observations.length);
      row.cost+=Math.min(1e12,(value-limit)/(limit||1));
      row.complete=false;
    } else row.passed++;
  }
  row.observations.push(value);
  return row;
}

type Metrics={failed:number;breaches:number;worst:number;loss:number;objective:number};
export type Scorecard={failed:number;score:Metrics};
// Equivalent permutations of a symmetric fault graph can differ in the
// last few floating-point bits. Round ONLY ranking metrics. Check acceptance
// with unrounded numbers, retain full precision in every evidence row.
export function rankMetric(x:number) {
  return Number(x.toPrecision(13));
}

/** Ranking is a lexicographic comparison. Satisfy the checks and numerical
 * agreement first, then optimize the stated objective. The existing design
 * always wins an exact tie. */
export function designRank(policy:Synthesis,c:Architecture,card:Scorecard) {
  const {failed,score}=card;
  const target=policy.priority==="risk" ? c.risk??1 : policy.priority==="cost" ? c.cost : score.objective;
  return [Number(score.failed>0),failed,score.failed,score.worst,score.breaches,rankMetric(score.loss),
    rankMetric(target),c.cost,rankMetric(c.risk??0),rankMetric(score.objective),c.changes];
}

export function compareRank(a:number[],b:number[]) {
  for(let i=0;i<a.length;i++) if(a[i]!==b[i]) return a[i]<b[i] ? -1 : 1;
  return 0;
}

/** Show distinct non-dominated successful designs. A search frontier
 * concerns only screening conditions, even after confirmation is available. */
export function frontier(placements:Architecture[],ranks:Scorecard[]) {
  const feasible=placements.flatMap((p,id)=>{
    const {failed,score}=ranks[id];
    if(failed || score.failed || score.breaches) return [];
    return [{id,values:[p.cost,rankMetric(p.risk??0),rankMetric(score.objective)]}];
  });
  return feasible.filter(({id,values})=>!feasible.some(o=>
    o.id!==id && o.values.every((v,i)=>v<=values[i]) && ((placements[o.id].changes<placements[id].changes || (o.id<id && placements[o.id].changes===placements[id].changes)) || o.values.some((v,i)=>v<values[i]))))
    .sort((a,b)=>compareRank(a.values,b.values)).map(o=>o.id);
}
