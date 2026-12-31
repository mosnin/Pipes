import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import {checkTransfer} from "@/domain/cloud/shared-text";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {schema} from "./selection";
import {review} from "./review";
import {metrics} from "./metrics";

const proof=z.string().regex(/^fsg_[0-9a-f]{64}$/);
const write=z.strictObject({request:schema,expected:proof});
const read=write.extend({expected:proof.optional(),
  show:z.enum(["summary","ranking","time","members","checks","audit","trial","findings","tracking","patch"]).default("summary")});

export async function inspectSensitivity(a:Assembly,input:unknown,offset=0,limit=6){
  const {request,show,expected}=parse(read,input);
  if(show==="patch"&&!expected)fail("Supply the expected value from the proposed change.");
  checkTransfer(a.book);
  const {report:r,book}=await review(a,request);
  if(expected&&expected!==r.expected)fail("The sensitivity review changed. Reopen the source and settings.");
  const id={expected:r.expected};
  function page<T>(items:T[]){
    const rows=items.slice(offset,offset+limit),end=offset+rows.length;
    return {...id,total:items.length,rows,...(end<items.length?{next:end}:{})};
  }
  if(show==="ranking")return page(r.settings);
  if(show==="time")return {...page(r.steps.windows),clock:r.clock,initial:r.steps.initial,
    initialPositive:r.steps.initialPositive,initialNegative:r.steps.initialNegative,mass:r.steps.mass,gap:r.steps.gap};
  if(show==="members")return page(r.members);
  if(show==="checks")return {...id,check:r.check,original:r.original,refined:r.refined,skipped:r.skipped};
  if(show==="tracking")return {...id,packet:metrics(r)};
  if(show==="audit")return {...id,source:r.source,goal:r.goal,request:r.request,original:r.original,refined:r.refined};
  if(show==="trial"){
    if(!r.trial)fail("Provide a setting and an absolute change.");
    const rows=r.trial.cases.map(({findings,...row})=>({...row,findings:findings.length}));
    return {...page(rows),planned:r.trial.planned,forecast:r.trial.forecast,blocked:r.trial.blocked,draft:r.draft};
  }
  if(show==="findings"){
    if(!r.trial)fail("Test a change before requesting individual readings.");
    const slice=page(r.trial.cases.flatMap((c,i)=>c.findings.map(x=>({...x,case:i}))));
    return {...slice,rows:slice.rows.map(x=>{
      const {variable,min,max}=a.goals[x.goal];
      return {...x,path:variable,min,max};
    })};
  }
  if(show==="patch"){
    if(!book||!r.draft)fail(r.trial?.blocked??"Test a setting change before requesting a patch.");
    checkTransfer(book);
    return {...id,draft:r.draft,patch:{sensitivity:{request,expected}}};
  }
  const {path,slope,integer,reference,copies}=r.selected;
  return {...id,target:r.goal.variable,reading:r.goal.reading,value:r.reading,unit:r.unit,
    groups:r.settings.length,settings:r.total,path,slope,reference,copies,integer,
    probe:r.check.status,ties:r.original.ties,cautions:r.original.notices.map(x=>x.kind),
    half:r.refined?.slope,skipped:r.skipped,
    ...(r.trial?{predicted:r.trial.forecast,actual:r.trial.cases[0]?.after,cases:r.trial.cases.length,
      blocked:r.trial.blocked,draft:r.draft}:{})};
}

export async function saveSensitivity(a:Assembly,input:unknown){
  const {request,expected}=parse(write,input);
  if(request.change===undefined)fail("Review a proposed setting first.");
  checkTransfer(a.book);
  const {report,book}=await review(a,request);
  if(report.expected!==expected)fail("The sensitivity review changed. Verify this proposal on the intended version.");
  if(!book||!report.draft)fail(report.trial?.blocked??"A verified draft is required.");
  checkTransfer(book);
  return book;
}
