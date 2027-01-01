import {canonicalJson} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {releaseId} from "../release";
import {study} from "../study";
import {fixed,intervals,type Plan} from "./plan";
import {points,type Point} from "./reduce";

export async function reviewRank(a:Assembly,p:Plan,row:Point){
  if(await releaseId(a.book)!==p.quote.release)fail("Check the pinned source.");
  const ranks=intervals(p),rank=row.rank;
  if(rank!=="0"&&!ranks.includes(rank))fail("Select a measured design.");
  const s=study(a,fixed(p.request.study,[rank==="0"?ranks[0]:rank]));
  const index=rank==="0"?0:1;
  const actual=(await points(s))[index];
  if(canonicalJson(actual)!==canonicalJson(row))fail("A screening measurement changed since selection.");
  const candidate=s.candidates[index];
  return {rank,candidate,trace:actual.trace,
    trials:s.trials.filter(r=>r.candidate===index).sort((x,y)=>x.scenario-y.scenario)};
}
export type Review=Awaited<ReturnType<typeof reviewRank>>;
export function readings(a:Assembly,review:Review,index:number){
  const coarse=review.trials.find(t=>t.phase==="design"&&t.scenario===index);
  const fine=review.trials.find(t=>t.phase==="finer"&&t.scenario===index);
  if(!coarse||!fine)fail("Choose an available screening condition.");
  const cells=a.goals.map((goal,i)=>({
    label:goal.name,variable:goal.variable,low:goal.min,high:goal.max,
    coarse:coarse.observations[i],fine:fine.observations[i],failed:coarse.breaches.includes(i)||fine.breaches.includes(i)
  }));
  return {index,cells,stable:!!fine.pair&&fine.pair.reasons.every(r=>r==="criteria"),complete:coarse.complete&&fine.complete,invalid:!!(coarse.error||fine.error),
    missed:coarse.missing+fine.missing,unsafe:coarse.unsafe+fine.unsafe,overloads:coarse.budgets+fine.budgets};
}
