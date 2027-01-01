import {assemble,type Assembly} from "../assemble";
import {fail} from "../format";
import {rational} from "./model";
import {certify,type Proof,type Proposal,type Observation} from "./proof";

export function append(a:Assembly,chosen:Proposal){
  const book=structuredClone(a.book);
  const spec=book.definitions.find(d=>d.id===chosen.definition)?.portContract??fail("The definition changed.");
  spec.provides=[...(spec.provides??[]),chosen.clause];
  return assemble(book);
}

function key(r:Observation){
  return [r.scope,r.part,r.role,r.rule.id].join("/");
}

/** Recheck all old obligations, including branches outside the selected path.
 * Numeric row IDs may shift when a new clause is added to every occurrence. */
function compare(before:Proof,after:Proof,q:Proposal){
  if(!after.direct||!after.installed||after.checks.length!==before.checks.length+q.copies)
    fail("The proposal did not preserve local obligations. Check every installation.");
  const index=new Map(after.checks.map(c=>[key(c),c]));
  for(const c of before.checks){
    const b=index.get(key(c));
    if(!b||c.local.value!==b.local.value||c.installed.value!==b.installed.value||
      c.rule.max!==b.rule.max||c.status==="verified"&&b.status!=="verified"||
      c.boundary&&(!b.boundary||rational(c.boundary.value).cmp(rational(b.boundary.value))<0))
      fail("A previous limit regressed while refining the contract.");
  }
  const original=before.checks.find(c=>c.id===q.source)!;
  const current=index.get(key(original))!;
  return {source:before.expected,target:after.expected,
    check:original.id,scope:original.scope,subject:original.rule.name,unit:original.rule.unit,
    max:original.rule.max,before:original.boundary!.value,after:current.boundary!.value,
    proposal:q.id,definition:q.definition,from:q.from,clause:q.clause,copies:q.copies,
    excludes:q.excludes,counts:after.counts,total:after.checks.length};
}
type Step=ReturnType<typeof compare>;
type Stop="verified"|"step_limit"|"no_rule"|"work_limit";
export type Track={
  start:string;finish:string;limit:number;steps:Step[];stop:Stop;totals:Proof["totals"]
};

/** Deterministic, bounded counterexample refinement. A cut can move a
 * gap down a level or leave a tied maximum. Only the full result counts. */
export async function follow(a:Assembly,start:Proof,limit:number){
  if(start.status!=="gap"||!start.direct||!start.installed||!start.proposals.length)
    fail("Start refinement from a contract gap with a checked proposal.");
  const totals={...start.totals};
  const steps:Step[]=[];
  let next=a,proof=start;
  let stop:Stop="step_limit";
  while(true){
    const q=proof.proposals[0];
    if(proof.status==="verified"){stop="verified";break;}
    if(steps.length>=limit)break;
    if(!q){stop=proof.limited?"work_limit":"no_rule";break;}
    if(totals.operations>=2_000_000||totals.solves>=4096||totals.expansion>=2_000_000||totals.pivots>=8192){
      stop="work_limit";break;
    }
    const candidate=append(next,q);
    const result=await certify(candidate);
    steps.push(compare(proof,result,q));
    for(const field of ["operations","pivots","solves","expansion"] as const)totals[field]+=result.totals[field];
    next=candidate;proof=result;
  }
  if(!steps.length)fail("This model needs a separate review for each proposed rule.");
  const track:Track={start:start.expected,finish:proof.expected,limit,stop,steps,totals};
  return {next,proof,track};
}
