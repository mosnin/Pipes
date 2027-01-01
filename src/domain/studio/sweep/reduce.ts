import {canonicalJson} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {fail,type Book} from "../format";
import {releaseId} from "../release";
import {score,study,studySeries,type Study} from "../study";
import {compareRank,designRank} from "../architecture/analysis";
import {jointAxes} from "../architecture/joint";
import {placementSpace} from "../architecture/space";
import {batch,batches,digest,fixed,intervals,SWEEP,type Plan} from "./plan";

export type Point={
  rank:string;order:number[];passed:boolean;invalid:boolean;
  failed:number;disagreements:number;cost:number;changes:number;value?:number;risk?:number;trace:string;
};
export type Piece={id:string;plan:string;part:number;rows:Point[]};
export type Receipt=Pick<Piece,"id"|"part">;
const byRank=(a:string,b:string)=>a.length-b.length||(a<b?-1:a===b?0:1);
export const byOrder=(x:Point,y:Point)=>compareRank(x.order,y.order)||byRank(x.rank,y.rank);

function spaceFor(a:Assembly,p:Plan){
  const spec=p.request.study;
  if(!a.book.family||!spec.synthesis||p.quote.engine!==SWEEP)fail("Use the original library and search engine.");
  return placementSpace(a.book.family,spec.synthesis.budget,jointAxes(a,spec.axes,[]));
}

export async function points(s:Study){
  const spec=s.spec;
  return Promise.all(s.candidates.map(async c=>{
    const placement=c.architecture!;
    const rows=s.trials.filter(t=>t.candidate===c.id&&t.phase!=="validation"&&t.scenario<spec.design.length);
    const fine=rows.filter(r=>r.phase==="finer");
    if(rows.length!==spec.design.length*2||fine.length!==spec.design.length)fail("Incomplete clock pair.");
    const failed=fine.filter(r=>!r.pair?.ok).length;
    const disagreements=fine.filter(r=>!r.pair||r.pair.reasons.some(reason=>reason!=="criteria")).length;
    const metrics=score(rows,spec.objective);
    const invalid=metrics.failed>0;
    const order=designRank(spec.synthesis!,placement,{failed,score:metrics});
    // Local proposal numbers differ between groups. Hash every screening
    // observation and requirement outcome using the canonical rank instead.
    const trace=await digest(rows.map(t=>({...t,candidate:placement.rank})));
    return {
      rank:placement.rank,order,passed:!failed&&!invalid&&!metrics.breaches,invalid,
      failed,disagreements,cost:placement.cost,changes:placement.changes,trace,
      ...(placement.risk!==undefined?{risk:placement.risk}:{}),
      ...(spec.objective&&!invalid?{value:metrics.objective*(spec.objective.direction==="min"?1:-1)}:{})
    };
  }));
}

async function receipt(plan:string,part:number,rows:Point[]){
  return {id:"sp_"+await digest({plan,part,rows}),plan,part,rows};
}

/** No reserved case enters a group. Only a trusted runtime produces a receipt. */
export async function screen(a:Assembly,p:Plan,part:number):Promise<Piece>{
  const ranks=batch(p,part);
  if(p.quote.engine!==SWEEP||p.quote.release!==await releaseId(a.book))fail("The source changed. Check the plan again.");
  const rows=await points(study(a,fixed(p.request.study,ranks)));
  return receipt(p.quote.id,part,rows);
}

/** One private, release-pinned screening session per local worker. The
 * single-group path remains independent for remote workers and replay. */
export async function openScreening(book:Book,plan:Plan){
  if(plan.request.study.validation.length)fail("Remove reserved loads before screening.");
  const p=structuredClone(plan);
  const source=assemble(book).book;
  if(p.quote.engine!==SWEEP||p.quote.release!==await releaseId(source))fail("The source changed. Check the plan again.");
  const ranks=batches(p);
  const run=studySeries(source).study;
  return async(part:number):Promise<Piece>=>{
    const rows=await points(run(fixed(p.request.study,ranks(part))));
    return receipt(p.quote.id,part,rows);
  };
}

/** Non-dominated triples. After sorting by cost, only the smallest
 * objective seen at or below this risk matters. A prefix-minimum tree
 * keeps this O(n log n) for the full fleet, including ties. */
export function envelope(rows:Point[]){
  const ordered=rows.filter(r=>r.passed).sort((a,b)=>
    a.cost-b.cost||a.order[8]-b.order[8]||a.order[9]-b.order[9]||a.changes-b.changes||byRank(a.rank,b.rank));
  const levels=[...new Set(ordered.map(r=>r.order[8]))].sort((x,y)=>x-y);
  const index=new Map(levels.map((v,i)=>[v,i+1]));
  const best=new Float64Array(levels.length+1).fill(Infinity);
  const ids:string[]=[];
  for(const p of ordered){
    const slot=index.get(p.order[8])!;
    let min=Infinity;
    for(let i=slot;i>0;i-=i&-i)min=Math.min(min,best[i]);
    if(min<=p.order[9])continue;
    ids.push(p.rank);
    for(let i=slot;i<best.length;i+=i&-i)best[i]=Math.min(best[i],p.order[9]);
  }
  return ids;
}

export type Result={
  id:string;plan:string;rows:Point[];frontier:string[];shortlist:string[];
  best:Point;passing:number;invalid:number;groups:Receipt[];
};

/** Select a small comparison that includes the winner and as many of
 * its matched reversals as fit. Never introduce a rank we did not test. */
function finalists(space:ReturnType<typeof spaceFor>,rows:Point[],best:Point,frontier:string[],limit:number){
  const chosen=space.decode(BigInt(best.rank));
  const selected=new Set([best.rank,"0"]);
  const neighbors=rows.filter(row=>row.changes<best.changes&&
    space.decode(BigInt(row.rank)).every((x,i)=>!x||x===chosen[i]));
  const trade=new Set(frontier);
  const ordered=rows.slice().sort(byOrder);
  for(const point of [...neighbors.sort((x,y)=>y.changes-x.changes||byOrder(x,y)),...ordered.filter(r=>trade.has(r.rank)),...ordered]){
    if(selected.size>=limit)break;
    selected.add(point.rank);
  }
  return [...selected].sort(byRank);
}

export async function combine(a:Assembly,p:Plan,pieces:Piece[]):Promise<Result>{
  const q=p.quote;
  if(pieces.length!==q.parts)fail("All groups must finish before selection.");
  if(await releaseId(a.book)!==q.release)fail("Check the source fingerprint.");
  const space=spaceFor(a,p);
  const all=intervals(p);
  const groups:Receipt[]=[],rows:Point[]=[];
  let anchor="";
  for(const [i,piece] of pieces.slice().sort((x,y)=>x.part-y.part).entries()){
    const {part,id}=piece;
    if(piece.plan!==q.id||i!==part||id!==(await receipt(q.id,part,piece.rows)).id)
      fail("Mixed, duplicated or changed screening receipt.");
    const expected=["0",...all.slice(i*q.partSize,(i+1)*q.partSize)];
    if(expected.length!==piece.rows.length)fail("A group returned an incomplete comparison.");
    piece.rows.forEach((point,k)=>{
      if(point.rank!==expected[k])fail("Unexpected design rank in a group.");
      const match=space.describe(space.decode(BigInt(point.rank)));
      if(!match||point.cost!==match.cost||point.changes!==match.changes||point.order.length!==11||
        !point.order.every(Number.isFinite))fail("Invalid assignment or comparison.");
      if(k===0){
        const value=canonicalJson(point);
        if(i&&anchor!==value)fail("The installed design differs between workers. Recheck the original.");
        anchor=value;
        if(i)return;
      }
      rows.push(point);
    });
    groups.push({part,id});
  }
  if(rows.length!==q.designs)fail("The assessed designs do not cover the plan.");
  const best=rows.reduce((x,y)=>byOrder(x,y)<=0?x:y);
  const frontier=envelope(rows);
  const shortlist=finalists(space,rows,best,frontier,q.finalists);
  const id="sd_"+await digest({plan:q.id,groups,frontier,shortlist,best:best.rank});
  return {id,plan:q.id,rows,frontier,shortlist,best,passing:rows.filter(r=>r.passed).length,
    invalid:rows.filter(r=>r.invalid).length,groups};
}

export async function checkReplay(s:Study,result:Result){
  if(s.candidates[s.selected].architecture?.rank!==result.best.rank)
    fail("Screening selected a different design. Confirmation is blocked.");
  const actual=await points(s);
  const original=new Map(result.rows.map(r=>[r.rank,r]));
  if(actual.length!==result.shortlist.length||actual.some((r,i)=>r.rank!==result.shortlist[i]||
    canonicalJson(r)!==canonicalJson(original.get(r.rank))))
    fail("Screening measurements changed during replay. Confirmation is blocked.");
}

/** Recheck the entire shortlist before unlocking any reserved case. If no
 * design passed, leave the reserved cases unused. */
export async function finalRequest(a:Assembly,p:Plan,result:Result){
  if(p.quote.id!==result.plan||await releaseId(a.book)!==p.quote.release)fail("Check the frozen selection and source.");
  const ranks=result.shortlist.slice(1);
  await checkReplay(study(a,fixed(p.request.study,ranks)),result);
  return fixed(p.request.study,ranks,result.best.passed);
}
