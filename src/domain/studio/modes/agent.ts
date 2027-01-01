import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {address,fail} from "../format";
import {releaseId} from "../release";
import {channels,index,match,plan,readings,request,sample} from "./study";
import {change,hash,preview,study} from "./receipt";

const query=z.strictObject({
  show:z.enum(["quote","summary","rows","signals","occurrences","cases","checks","read","preview"]).default("summary"),
  edit:change.optional(),request:request.optional(),expected:hash.optional(),
  observed:z.record(address,z.number().finite()).optional(),
  id:index.optional(),at:z.number().int().min(0).max(31).optional()
});

export async function inspect(a:Assembly,raw:unknown,offset=0,limit=6){
  const v=parse(query,raw),show=v.show;
  const source=await releaseId(a.book);
  const base={source,draft_only:true,external_action_authorized:false};
  function page<T>(rows:T[],max=8){
    const items=rows.slice(offset,offset+Math.min(limit,max)),next=offset+items.length;
    return {total:rows.length,items,...(next<rows.length?{next}:{})};
  }
  if((show==="read")!==!!v.observed||(show==="cases")!==(v.at!==undefined)||
    (show==="checks")!==(v.id!==undefined)||(show==="preview")!==!!v.edit)
    fail("Supply observed for read, at for cases, id for checks and edit for preview only.");
  if(show==="preview"){
    if(v.request||v.expected)fail("Send only the mode edit for preview.");
    const {checked,path}=await preview(a,v.edit!);
    return {...base,path,checked,operation:v.edit!.op,active_links_changed:false};
  }
  if(show==="quote"){
    if(v.expected)fail("Request a fresh quote without a report.");
    return {...base,...plan(a,v.request??{}).quote};
  }
  if(show!=="summary"&&!v.expected)fail("Repeat the request with expected from the mode summary.");
  const s=await study(a,v.request??{});
  if(v.expected&&v.expected!==s.expected)fail("The installed study changed. Run the summary again.");
  const tag={...base,expected:s.expected};
  if(show==="summary"){
    const first=s.rows.find(r=>r.status!=="pass");
    const ambiguous=s.rows.find(r=>r.confidence==="conditional");
    return {...tag,...s.summary,firstIssue:first?.id,firstConditional:ambiguous?.id};
  }
  if(show==="occurrences")return {...tag,...page(s.list.map(({path,name,definition,spec:m},i)=>
    [i,path,name,definition,m.cases.length,new Set(m.cases.map(c=>c.rank)).size,m.signals.length]))};
  if(show==="signals")return {...tag,...page(channels(s).map(c=>[c.path,c.unit,c.tolerance,c.cost,c.i]))};
  if(show==="cases"){
    const instance=s.list[v.at!]??fail("Choose an occurrence index from the report.");
    const {spec:m,path}=instance;
    return {...tag,path,...page(m.cases.flatMap((c,i)=>m.basis.length?
      m.basis.map((b,j)=>[i,c.rank,b.path,c.values[j],b.unit,m.signals.some(s=>s.index===j)]):[[i,c.rank]]))};
  }
  if(show==="rows")return {...tag,complete:s.summary.complete,...page(s.rows.map(r=>[
    r.id,r.status,r.confidence,r.cases,r.misses,r.otherFailures,r.alternative??null]),8)};
  if(show==="read"){
    const {possible,failures,layouts,status}=match(s,v.observed!);
    return {...tag,status,layouts,holds:failures.length,firstHold:failures[0],...page(possible,24)};
  }
  const row=s.rows.find(r=>r.id===v.id)??fail("Choose a combination on the current page.");
  return {...tag,id:v.id,status:row.status,confidence:row.confidence,conflicts:row.conflicts.length,
    firstConflict:row.conflicts[0],alternative:row.alternative,issue:row.issue,cases:row.cases,
    localFailures:row.localFailures,otherFailures:row.otherFailures,
    ...(s.summary.readings<=8?{sample:sample(s,row)}:{}),
    ...page(readings(s,row).map(v=>[v.index,v.name,v.path,v.normal,v.fine,v.unit,v.min??null,v.max??null,v.pass]),4)};
}
