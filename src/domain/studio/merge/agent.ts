import {z} from "zod";
import {canonicalJson} from "../../runs/version";
import {parse} from "../../cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {resolutionFields} from "./contract";
import {SIDES,type EditRow} from "./reconcile";
import {reviewDrafts} from "./sample";
import {scan} from "./review";
import {searchSchema,selected,proposal,verdict,defaultMenu,candidateEdits} from "./alternatives";
import {explore} from "./search";

const input=z.union([z.string().min(1).max(128),z.record(z.string(),z.unknown())]);
const query=z.strictObject({
  left:input.optional(),right:input.optional(),
  sample:z.enum(["teams","conflict"]).optional(),
  ...resolutionFields,stamp:resolutionFields.stamp.optional(),expected:resolutionFields.expected.optional(),
  show:z.enum(["summary","edits","conflicts","sources","settings","pools","events","trace","signals","targets","menu","alternatives","options","interactions","trials"]).default("summary"),
  search:searchSchema.optional(),reference:z.string().regex(/^fw_[a-f0-9]{64}$/).optional(),
  index:z.number().int().min(0).max(31).optional(),
  fine:z.boolean().default(false),all:z.boolean().default(false)
});
const summary=(v:unknown)=>{
  if(v===undefined)return null;
  const json=canonicalJson(v);
  return json.length<129?v:{size:json.length,preview:json.slice(0,100)};
};
const describe=({id,path,action,detail,values,choice,unresolved}:EditRow)=>({
  id,path,action,detail,...(choice?{choice}:{}),...(unresolved?{unresolved}:{}),
  ...Object.fromEntries(SIDES.map((side,i)=>[side,summary(values[i])]))
});

export async function inspectMerge(base:Assembly,value:unknown,read:(s:z.output<typeof input>)=>Promise<Assembly>,offset=0,limit=8){
  const q=parse(query,value);
  if(q.sample?(q.left||q.right):(!q.left||!q.right))fail("Use two versions or the research sample.");
  if(Object.keys(q.picks).length&&!q.stamp)fail("Supply the source stamp before choosing edits.");
  if(q.fine&&q.show!=="signals"&&q.show!=="targets")fail("Use fine for signals or targets.");
  if(q.all&&q.show!=="signals")fail("Use all for signals.");
  if((q.index!==undefined)!==(q.show==="trace"))fail("Pass an event index only to read a trace.");
  const search=["alternatives","options","interactions","trials"].includes(q.show);
  if(!search&&(q.search||q.reference))fail("Use search and reference for alternative designs only.");
  if(search&&!q.expected&&!q.sample)fail("Pin the original expected result before comparing alternatives.");
  if(search&&q.show!=="alternatives"&&!q.reference)fail("Pass the reference returned by alternatives.");
  const [left,right]=q.sample?Object.values(reviewDrafts(base,q.sample==="conflict")):
    await Promise.all([read(q.left!),read(q.right!)]);
  const review=await scan([base,left,right],q.picks,q.scenario);
  const {stamp,sources,rows,conflicts,pending,outcome,error}=review;
  if(q.stamp&&q.stamp!==stamp)fail("Different base or drafts. Read a new summary.");
  if(q.expected&&q.expected!==outcome?.expected)fail("Review evidence changed. Read a new summary.");
  const header={stamp,...(outcome?{expected:outcome.expected}:{}),external_action_authorized:false};
  const page=<T>(items:T[],details:object={})=>{
    const list=items.slice(offset,offset+Math.min(16,limit)),next=offset+list.length;
    return {...header,...details,total:items.length,items:list,...(next<items.length?{next}:{})};
  };
  if(q.show==="sources")return {...header,...sources,...(outcome?{target:outcome.target}:{})};
  if(q.show==="edits"||q.show==="conflicts")
    return page(rows.filter(r=>q.show==="edits"||r.action==="conflict").map(describe),{pending,conflicts});
  if(q.show==="summary"){
    const language=outcome?.language,s=outcome?.replay;
    return {...header,edits:rows.length,pending,conflicts,...(error?{invalid:error}:{}),
      ...(outcome?{target:outcome.target,flags:outcome.flags,
        over:outcome.pools.filter(p=>(p.entries[3]?.margin??0)<0).length,settings:outcome.controls.length,
        replay:s?.status,grids:s?.grids.map(g=>[g.dt,g.changed,g.differences,g.incompatible]),
        ...(s?.reason?{limit:s.reason}:{}),
        ...(language?{events:language.status,closed:language.closed,states:language.states,witnesses:language.witnesses.length}:{}),
        draft_only:true}:{})};
  }
  if(!outcome)return fail("Resolve the field conflicts and rebuild the system before reading evidence.");
  if(q.show==="menu")return page(candidateEdits(rows).map(row=>({
    id:row.id,path:row.path,from:row.choice??row.action
  })),{defaults:defaultMenu(rows,outcome)});
  if(search){
    const result=await explore([base,left,right],review,q.search);
    const {menu,reference,status,best,lower,complete,options,minimums,tiedComplete,cores,trials,
      passed,failed,invalid,unresolved}=result;
    if(q.reference&&reference!==q.reference)fail("The alternative study changed. Check the choices and menu again.");
    const {groups}=menu;
    const note={reference,relative_to:"retained_requests",draft_only:true};
    const choices=options.map(({mask,...entry})=>({...entry,mask,withdraw:selected(groups,mask)}));
    if(q.show==="options")return page(choices,note);
    if(q.show==="interactions")return page(cores.map(({check,keep,minimal,reversed})=>({
      check,keep:selected(groups,keep),minimal,
      ...(reversed.length?{cleared_by:reversed.map(one=>selected(groups,one))}:{})
    })),note);
    if(q.show==="trials")return page(trials.map(t=>({...t,verdict:verdict(t),withdraw:selected(groups,t.mask)})),note);
    return {...header,...note,status,best,lower,complete,minimums,tiedComplete,
      menu,tested:trials.filter(t=>!t.bounded).length,total:trials.length,passed,failed,invalid,unresolved,
      alternatives:choices.length,interactions:cores.length,
      ...(options.length?{first:choices[0],review_picks:proposal(groups,options[0].mask,q.picks)}:{})};
  }
  if(q.show==="pools")return page(outcome.pools);
  if(q.show==="settings")return page(outcome.controls);
  const lang=outcome.language;
  if(q.show==="events")return page((lang?.witnesses??[]).map(({events,check,expected,actual},index)=>({
    index,check,required:expected,actual,length:events.length,first:events.slice(0,4)
  })),{status:lang?.status??"none",closed:lang?.closed,limit:lang?.limit,transitions:lang?.transitions});
  if(q.show==="trace"){
    const w=lang?.witnesses[q.index!];
    if(!w)return fail("Choose a witness from this review.");
    return page(w.events,{check:w.check,actual:w.actual,required:w.expected});
  }
  const grid=outcome.replay.grids[q.fine?1:0];
  if(!grid)return fail("No results for that step. Check the replay limits in the summary.");
  if(q.show==="targets")return page(grid.measures,{dt:grid.dt});
  return page(grid.signals.filter(s=>q.all||s.differences||s.status==="incompatible").map(({bands:_bands,...row})=>row),{dt:grid.dt,ticks:grid.ticks});
}
