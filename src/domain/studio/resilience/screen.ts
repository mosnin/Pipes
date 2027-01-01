import { fail } from "../format";
import type { Study, StudySpec } from "../study";

// One bit per candidate including the unchanged design. Case i contributes
// precisely the candidates it excluded on a two-step replay. Validation,
// probe results and challenger ranking never enter this optimization.
export function minimumCover(rows:bigint[],count:number) {
  if (!Number.isSafeInteger(count) || !count || count<1 || !rows.length || rows.length*count>64)
    fail("Use a paired study within the simulation budget.");
  const shorter=(a:number[],b:number[])=>{
    if(a.length!==b.length)return a.length<b.length;
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i];
    return false;
  };
  let rejected=0n;
  const best=new Map<bigint,number[]>([[0n,[]]]);
  // At most 64 pairs, so either dimension has size at most eight.
  // There are at most 256 reachable unions even on the largest grid.
  for (const [i,row] of rows.entries()) {
    if(row<0n || row >= 1n<<BigInt(count))fail("Mask outside candidate grid.");
    rejected|=row;
    for(const [seen,previous] of [...best]) {
      const next=seen|row;
      if(seen===next)continue;
      const plan=[...previous,i],prior=best.get(next);
      if(!prior||shorter(plan,prior))best.set(next,plan);
    }
  }
  const ids=(mask:bigint)=>Array.from({length:count},(_,i)=>i).filter(i=>!!(mask & 1n<<BigInt(i)));
  const indices=best.get(rejected)!;
  const cases=indices.map(index=>{
    const others=indices.reduce((mask,j)=>index===j?mask:mask|rows[j],0n);
    return {index,rejects:ids(rows[index]),necessary:ids(rows[index]&~others)};
  });
  return {rejected:ids(rejected),cases,states:best.size,masks:rows.map(String),
    simulations:2*count*cases.length,original:2*count*rows.length};
}

export function regressionScreen(data:Study) {
  if(!data.resilience||!data.spec.resilience)fail("Choose a resilience study.");
  const count=data.candidates.length;
  const rows=data.spec.design.map(()=>0n);
  const seen=new Set<number>();
  for(const t of data.trials) {
    if(t.phase!=="finer"||t.scenario>=rows.length)continue;
    const at=t.scenario*count+t.candidate;
    if(t.scenario<0 || t.candidate<0 || t.candidate>=count || seen.has(at) || !t.pair)
      fail("Inconsistent design matrix.");
    seen.add(at);
    if(!t.pair.ok)rows[t.scenario]|=1n<<BigInt(t.candidate);
  }
  if(seen.size!==rows.length*count)fail("Cannot compress an incomplete comparison.");
  return minimumCover(rows,count);
}
export type RegressionScreen=ReturnType<typeof regressionScreen>;

/** A smoke test for regressions in the recorded failure pattern. It can
 * never be used for confirmation, even when it reproduces every rejection. */
export function screenRequest(data:Study, screen=regressionScreen(data)):StudySpec {
  const request=structuredClone(data.request??data.spec);
  const s=request.resilience!;
  if (!screen.cases.length)fail("There are no rejected designs to reproduce.");
  request.design=screen.cases.map(({index})=>data.spec.design[index]);
  s.design=screen.cases.map(({index})=>data.spec.resilience!.design[index]);
  request.validation=[];
  s.validation=[];
  delete request.objective;
  delete s.challenge;
  return structuredClone(request);
}
