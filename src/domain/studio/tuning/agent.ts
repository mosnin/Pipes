import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import {checkTransfer} from "@/domain/cloud/shared-text";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {schema,worst} from "./bounds";
import {metrics} from "./metrics";
import {planStudy,tune,type Tuning} from "./search";

const proof=z.string().regex(/^ftn_[0-9a-f]{64}$/);
const write=z.strictObject({request:schema,expected:proof});
const read=write.extend({expected:proof.optional(),
  show:z.enum(["summary","plan","brief","settings","checks","rounds","attempts","pressure","cases","findings","audit","tracking","patch","passes","grid","screen","stability"]).default("summary")});

export async function inspectTuning(a:Assembly,input:unknown,offset=0,limit=6){
  const {request,expected,show}=parse(read,input);
  if(show==="patch"&&!expected)fail("Supply the expected value from the reviewed tuning request.");
  checkTransfer(a.book);checkTransfer(request);
  if(show==="plan"){
    if(expected)fail("A test plan has no review receipt. Recheck with a full study.");
    return {expected:undefined,status:"planned",...planStudy(a,request).overview};
  }
  const {report:r,book}=await tune(a,request);
  if(expected&&expected!==r.expected)fail("This design study changed. Reopen the settings and source.");
  const id={expected:r.expected};
  const stability=r.stability?{feedback:r.stability.mode,growing:r.stability.cases.filter(c=>c.after.counts?.growing).length,
    noDecay:r.stability.cases.filter(c=>c.issue).length}:{};
  if(show==="stability")return page(r.stability?.cases??[]);
  const summary=r.exchange?{passes:r.exchange.passes.length,added:r.exchange.added,
    grid:r.exchange.points.length,decision:r.exchange.passes.at(-1)!.response.decision,
    used:r.used,screening:r.exchange.screened,budget:r.budget}:{};
  function page<T>(items:T[]){
    const rows=items.slice(offset,offset+Math.min(24,limit)),end=offset+rows.length;
    return {...id,total:items.length,rows,...(end<items.length?{next:end}:{})};
  }
  if(show==="passes")return page(r.exchange?.passes.map(p=>({
    pass:p.ordinal,training:p.training,used:p.used,slopes:p.slopes,
    before:p.start,after:p.finish,rounds:p.rounds,attempts:p.proposals,stop:p.stop,
    screened:p.response.rows.length,decision:p.response.decision,promote:p.response.promote,
    deltas:p.deltas,candidate:p.candidate
  }))??[]);
  if(show==="grid"){
    const active=r.exchange;
    return page(active?.points.map(p=>{
      const replay=r.validation.cases.filter(c=>c.name===p.name);
      return {slot:p.slot,inputs:p.changes,addedAfter:active.passes.find(c=>c.response.promote===p.slot)?.ordinal,
        coarse:replay[0].passed,fine:replay[1].passed,held:replay.some(c=>c.issue)};
    })??[]);
  }
  if(show==="screen")return page(r.exchange?.passes.flatMap(p=>
    [...p.conditions.map(x=>({pass:p.ordinal,role:"design",...x})),...p.response.rows.map(x=>({pass:p.ordinal,role:"screen",...x}))])??[]);
  if(show==="settings")return page(r.axes.flatMap((x,i)=>x.members.map(m=>({axis:i,path:m.path,
    before:m.value,unit:m.unit,delta:r.deltas[i],after:m.value+r.deltas[i]}))));
  if(show==="checks")return page(r.checks);
  if(show==="rounds")return page(r.history.map(h=>({round:h.round,goal:h.goal,condition:h.condition,
    radius:h.radius,before:h.before,predicted:h.predicted,after:h.after,selected:h.selected,attempts:h.attempts,
    slopes:h.slopes,skipped:h.skipped,gap:h.proof?.gap,settled:h.proof?.settled,
    iterations:h.proof?.iterations,pivots:h.proof?.pivots})));
  if(show==="pressure")return page(r.history.flatMap(h=>h.proof?.pressures.map(v=>({round:h.round,...v}))??[]));
  if(show==="attempts")return page(r.attempts);
  if(show==="cases")return page(r.validation.cases);
  if(show==="findings")return page(r.validation.findings);
  if(show==="audit")return {...id,source:r.source,request:r.request,...stability,...summary,used:r.used,budget:r.budget,
    work:r.work,reserved:r.reserved,stop:r.stop,status:r.status,frozen:r.frozen,draft:r.draft};
  if(show==="tracking")return {...id,packet:metrics(r)};
  if(show==="patch"){
    if(!book||!r.draft)fail(r.blocked??"Verify a proposed design before requesting a patch.");
    checkTransfer(book);
    return {...id,draft:r.draft,patch:{tuning:{request,expected}}};
  }
  const outcome={...id,...stability,...summary,status:r.status,stop:r.stop,rounds:r.history.length,attempts:r.attempts.length,
    before:worst(r.initial).score,after:worst(r.final).score,cases:r.validation.cases.length,
    misses:r.validation.cases.filter(c=>c.issue).length,blocked:r.blocked,draft:r.draft};
  return show==="brief"?{...outcome,...brief(r)}:outcome;
}

// One read for an agent deciding whether a deeper review is useful.
// A slot indexes the grid, never the list of reserved cases.
function brief(r:Tuning){
  return {source:r.source,spent:r.used+r.reserved,limit:r.budget,
    moves:r.axes.flatMap((x,i)=>r.deltas[i]?[{path:x.path,copies:x.members.length,by:r.deltas[i]}]:[]),
    revisions:r.exchange?.passes.flatMap(({response})=>response.promote===undefined?[]:
      [{slot:response.promote,miss:response.rows.find(p=>p.slot===response.promote)?.score}]),
    firstFailure:r.validation.cases.find(v=>v.issue)?.name,
    decayIssue:r.stability?.cases.find(v=>v.issue)?.issue};
}

export async function saveTuning(a:Assembly,input:unknown){
  const {request,expected}=parse(write,input);
  checkTransfer(a.book);checkTransfer(request);
  const {report,book}=await tune(a,request);
  if(report.expected!==expected)fail("The review changed. Recheck these settings on the intended revision.");
  if(!book||!report.draft)fail(report.blocked??"A reviewed candidate is required.");
  checkTransfer(book);
  return book;
}
