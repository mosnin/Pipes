import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {type Assembly} from "../assemble";
import {releaseId} from "../release";
import {fail} from "../format";
import {architecturePlans} from "../architecture/plan";
import {jointAxes} from "../architecture/joint";
import {placementSpace} from "../architecture/space";
import {studySchema,type StudySpec} from "../study";

export const SWEEP="fabric1.sweep.v1";
export const MAX_PARTS=192;
export const sweepKey=z.string().regex(/^sw_[0-9a-f]{40}$/);
export const sweepSchema=z.strictObject({
  study:studySchema,
  designs:z.number().int().min(2).max(4097),
  partSize:z.number().int().min(1).max(48).default(12),
  finalists:z.number().int().min(2).max(60).default(12)
});
export type Request=z.input<typeof sweepSchema>;
export type Config=z.output<typeof sweepSchema>;
export type Quote={
  id:string;release:string;engine:string;total:string;affordable:string;designs:number;complete:boolean;
  parts:number;partSize:number;finalists:number;screening:number;checks:number;reserved:number;runs:number;
};
export type Plan={quote:Quote;request:Config};

export async function digest(value:unknown){
  return (await sha256Hex(canonicalJson(value))).slice(0,40);
}

/** The screening rank set is independent of the number and order of workers.
 * Sample one nonzero, affordable rank from each disjoint integer interval.
 * The seed is for reproducibility only. Every interval has positive length. */
export function targets(affordable:bigint,designs:number,seed:number){
  if(!Number.isInteger(designs)||designs<2||designs>4097||BigInt(designs)>affordable)
    fail("Choose between 2 and 4,097 available designs.");
  const n=BigInt(designs-1),span=affordable-1n;
  function draw(){
    seed=(seed+0x6d2b79f5)>>>0;
    let x=Math.imul(seed^(seed>>>15),1|seed);
    x^=x+Math.imul(x^(x>>>7),61|x);
    return BigInt((x^(x>>>14))>>>0);
  }
  return Array.from({length:Number(n)},(_,i)=>{
    const start=BigInt(i)*span/n;
    const size=(BigInt(i+1)*span/n)-start;
    let fraction=0n;
    if(size>1n)for(let k=0;k<6;k++)fraction=(fraction<<32n)|draw();
    return String(1n+start+((fraction*size)>>192n));
  });
}
/** Workers receive only screening conditions. The quote still binds the full request. */
export function screeningOnly(p:Plan):Plan {
  return {...p,request:{...p.request,study:{...p.request.study,validation:[]}}};
}

export function intervals(p:Plan){
  const q=p.quote;
  return targets(BigInt(q.affordable),q.designs,p.request.study.synthesis!.seed);
}

export function batches(p:Plan){
  const {parts,partSize:size}=p.quote;
  const ranks=intervals(p);
  return (index:number)=>{
    if(!Number.isSafeInteger(index)||index<0||index>=parts)fail("Choose a group inside the search.");
    return ranks.slice(size*index,size*(index+1));
  };
}

export function batch(p:Plan,index:number){
  return batches(p)(index);
}

export function fixed(study:StudySpec,ranks:string[],reserved=false):StudySpec{
  return {...study,validation:reserved?study.validation:[],synthesis:{...study.synthesis!,trials:ranks.length+1,ranks}};
}

/** Fewer groups repeat the anchor less often. Find the smallest group
 * size attaining the minimum number of groups, leaving headroom for each
 * worker. Study resource limits are monotone in batch length. */
export function economy(a:Assembly,p:Plan) {
  const ranks=intervals(p),q=p.quote,s=p.request.study;
  let low=q.partSize,high=Math.min(48,ranks.length,Math.floor(64/s.design.length)-1);
  let plan:ReturnType<typeof architecturePlans>|undefined;
  while(low<high) {
    const mid=Math.ceil((low+high)/2);
    plan??=architecturePlans(a.book);
    try { plan(fixed(s,ranks.slice(0,mid)));low=mid; }
    catch { high=mid-1; }
  }
  const groups=Math.ceil(ranks.length/low),partSize=Math.ceil(ranks.length/groups);
  const saved=(q.parts-groups)*s.design.length*2;
  return {partSize,groups,saved,runs:q.runs-saved};
}

/** Quote the maximum number of committed evaluations. An expired lease can
 * expend additional CPU but cannot produce two accepted groups. A repeated
 * baseline checks agreement between workers. The final confirmation is
 * conditional on exact replay of the selected comparison. */
export async function price(a:Assembly,input:unknown,workspace=""){
  const parsed=sweepSchema.safeParse(input);
  if(!parsed.success)fail("Check the search request. "+parsed.error.issues.slice(0,2).map(v=>v.path.join(".")+" "+v.message).join(", "));
  const request=parsed.data, spec=request.study, family=a.book.family;
  const policy=spec.synthesis;
  if(!family||!policy||spec.sizing||spec.calibration||spec.resilience||spec.schedules||spec.response)
    return fail("Use an implementation library with a synthesis policy and optional host settings.");
  if(policy.ranks)fail("The search assigns its own ranks.");
  // A single study's trial limit has no meaning for the whole fleet.
  if(policy.trials!==20)fail("Use designs and partSize instead of study.synthesis.trials.");
  const levels=jointAxes(a,spec.axes,[...spec.design,...spec.validation]);
  const space=placementSpace(family,policy.budget,levels);
  const designs=Math.min(Number(space.affordable),request.designs);
  const ranks=targets(space.affordable,designs,policy.seed);
  const partSize=Math.min(request.partSize,ranks.length);
  const parts=Math.ceil(ranks.length/partSize);
  if(parts>MAX_PARTS)fail("Use larger groups or fewer designs. A search supports "+MAX_PARTS+" groups.");
  const finalists=Math.min(request.finalists,designs);
  // Force study preflight on the two largest allocations. This validates
  // topology, both clocks, event bounds, sample count, and reserved cases.
  const preflight=architecturePlans(a.book);
  preflight(fixed(spec,ranks.slice(0,partSize)));
  const last=preflight(fixed(spec,ranks.slice(0,finalists-1),true));
  const release=await releaseId(a.book);
  const id="sw_"+await digest({engine:SWEEP,workspace,release,request});
  const screening=2*spec.design.length*(designs-1+parts);
  const checks=last.screening*2;
  const reserved=last.reserved;
  const quote:Quote={id,release,engine:SWEEP,total:String(space.total),affordable:String(space.affordable),
    designs,complete:BigInt(designs)===space.affordable,parts,partSize,finalists,screening,checks,reserved,
    runs:screening+checks+reserved};
  if(quote.runs>32768)fail("Reduce the number of designs or screening conditions to fit 32,768 runs.");
  if(new TextEncoder().encode(canonicalJson(request)).length>80_000)fail("Use a smaller search request.");
  return {quote,request};
}
