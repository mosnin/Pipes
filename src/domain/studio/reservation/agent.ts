import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import {sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {fail,identifier,MAX_QUANTITY} from "../format";
import {releaseId} from "../release";
import {printCertificate,study} from "./review";

const schema=z.strictObject({
  pool:identifier.optional(),amount:z.number().int().min(0).max(MAX_QUANTITY).optional(),
  show:z.enum(["catalog","summary","frontier","missing","selected","witness","ledger","proof"]).default("summary"),
  expected:z.string().regex(/^fcap_[a-f0-9]{64}$/).optional()
});
const base={draft_only:true,external_action_authorized:false};
function page<T>(items:readonly T[],offset:number,limit:number){
  const rows=items.slice(offset,offset+limit);
  const next=offset+rows.length;
  return {total:items.length,items:rows,...(next<items.length?{next}:{})};
}

export async function inspectReservation(a:Assembly,input:unknown,offset=0,limit=8){
  const {pool:id,amount,expected,show}=parse(schema,input);
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1)
    fail("Use nonnegative offsets and positive page sizes.");
  if(show==="catalog"){
    if(id!==undefined||expected!==undefined||amount!==undefined)fail("Request the resource catalog alone.");
    return {...base,source:await releaseId(a.book),
      ...page((a.book.pools??[]).map(p=>[p.id,p.limit,p.unit]),offset,Math.min(limit,8))};
  }
  if(!id)return fail("Choose a resource from the catalog.");
  if((show==="summary"||show==="proof")&&offset)fail("Use the first page for this result.");
  if(show!=="summary"&&!expected)fail("Pass expected from the reservation summary.");
  const {pool,tree,test,receipt:r}=await study(a,id,amount);
  if(expected&&expected!==r.expected)fail("The resource, test amount or installation changed.");
  const identity={...base,source:r.source,expected:r.expected,pool:id,amount:test.amount};
  if(show==="summary"){
    const {evidence:e}=r;
    return {...identity,engine:pool.engine,status:e.status,limit:e.limit,known:e.known,unit:pool.unit,
      instances:e.instances,missing:e.missing,last:e.last?.amount??null,first:e.first?.amount??null,
      simultaneous:test.simultaneous,peak:test.peak,minimum:test.count,previous:test.previous,
      replay:test.trace.peak,frontier:test.frontier.length};
  }
  if(show==="proof"){
    const {reservationProof}=await import("./proof");
    const source=reservationProof(r);
    return {...identity,format:r.format,index:r.pool,kernel:r.kernel,
      file_sha256:await sha256Hex(printCertificate(r)),
      lean_sha256:await sha256Hex(source),bytes:new TextEncoder().encode(source).length,
      claim:test.count===null?"all_fit":"minimum_overrun",lean_checked_here:false};
  }
  if(show==="frontier")return {...identity,...page(test.frontier,offset,Math.min(16,limit))};
  if(show==="ledger")return {...identity,index:r.pool,...page(r.rows,offset,Math.min(24,limit))};
  const active=new Set(test.trace.active);
  const order=show==="selected"?test.selected:show==="missing"?tree.gaps:test.trace.active;
  const {items,...counts}=page(order,offset,Math.min(4,limit));
  return {...identity,...counts,items:items.map(i=>({
    i,path:pool.shares[i].path,parent:r.rows[i][0],declared:r.rows[i][1]!==null,active:active.has(i),
    local:test.trace.local[i],subtree:test.trace.held[i]
  }))};
}
