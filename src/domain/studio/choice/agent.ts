import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail,identifier} from "../format";
import {releaseId} from "../release";
import {examples} from "./examples";
import {read,signal} from "./grid";
import {observe} from "./policy";
import {assess,transferable,trial} from "./study";

const observation=z.strictObject({
  probe:z.string().min(1).max(64),value:z.string().min(1).max(64),elapsed:z.number().int().min(0).max(1e9)
});
const query=z.strictObject({
  show:z.enum(["cases","plan","summary","conditions","options","readings","start","frontier","cell","trace","next","trial"]).default("summary"),
  case:identifier.optional(),plan:z.unknown().optional(),
  expected:z.string().regex(/^fpol_[0-9a-f]{64}$/).optional(),
  row:z.number().int().min(0).max(4095).optional(),option:z.number().int().min(0).max(23).optional(),
  history:z.array(observation).max(8).optional()
});
const local={draft_only:true,external_action_authorized:false};

export async function inspectChoice(a:Assembly,input:unknown,offset=0,limit=8){
  const q=parse(query,input),{show,expected}=q;
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1)
    fail("Use nonnegative offsets and positive page sizes.");
  const page=<T>(list:readonly T[])=>{
    const items=list.slice(offset,offset+Math.min(8,limit)),next=offset+items.length;
    return {total:list.length,items,...(next<list.length?{next}:{})};
  };
  const choices=examples(a);
  if(show==="cases"){
    if(Object.keys(q).length!==1)fail("List policy cases on their own.");
    return {...local,source:await releaseId(a.book),...page(choices.map(c=>[c.key,c.label,c.plan.kind]))};
  }
  if(q.case&&q.plan!==undefined)fail("Use one policy case or one plan.");
  if(q.history!==undefined&&show!=="next")fail("Use history only to ask for the next reading.");
  if(q.row!==undefined&&!["cell","trace","trial","options"].includes(show))fail("Select a row for options, cell, trial or trace only.");
  if(q.option!==undefined&&show!=="cell"&&show!=="trial")fail("Select an option for cell or trial only.");
  if(offset&&["plan","summary","next","trace","trial"].includes(show))fail("This policy view has one page.");
  const pick=q.case?choices.find(c=>c.key===q.case):choices[0];
  const request=q.plan===undefined?pick?.plan:q.plan;
  if(!request)fail("Choose a listed case or specify the complete policy plan.");
  if(show==="plan"){
    if(expected||q.plan!==undefined)fail("Request the original plan of a listed case.");
    return {...local,source:await releaseId(a.book),plan:read(request)};
  }
  if(show!=="summary"&&!expected)fail("Supply expected from the policy summary.");
  const r=await assess(a,request),{plan,problem:p,decision:d,record}=r;
  if(expected&&expected!==record.expected)fail("The policy changed. Recheck its summary.");
  const head={...local,source:record.source,expected:record.expected,status:d.status};
  if(show==="summary")return {...head,kind:plan.kind,id:p.id,unit:p.unit,conditions:record.conditions,options:record.options,
    checks:record.checks,open:d.open,firstOpen:d.firstOpen,blocked:d.blocked,witness:d.witness,
    limit:p.regret,max_wait:plan.max_wait,minimumWait:d.upper.minimumWait,
    lower:d.floor,upper:d.worst,fixed:d.upper.fixed,pro:transferable(r),next:observe(d,[])};
  // No row, option, branch ID or hidden state participates in the live protocol.
  if(show==="next")return {...head,next:observe(d,q.history??[])};
  if(show==="readings")return {...head,...page(p.axes.map(x=>({...x,price:plan.probes[x.name]??null})))};
  if(show==="frontier")return {...head,limit:p.regret,max_wait:plan.max_wait,...page(d.upper.points)};
  if(show==="start")return {...head,fixed:d.upper.fixed,...page(d.upper.first)};
  if(show==="conditions")return {...head,axes:p.axes.map(x=>x.name),...page(p.rows.map(({at},i)=>
    [i,...at,d.ledger[i]?.loss??null]))};
  const row=q.row??d.blocked??d.firstOpen??d.witness??0;
  if(!p.rows[row])fail("Choose a recorded condition.");
  const focus={...head,row,at:p.axes.map((x,i)=>[x.name,signal(p,row,i)])};
  if(show==="trace")return {...focus,audit_only:true,trace:d.ledger[row]??null};
  if(show==="options")return {...focus,...page(p.alternatives.map((x,i)=>({index:i,name:x,...d.rows[row].options[i]})))};
  const option=q.option??0,name=p.alternatives[option];
  if(!name)fail("Choose a recorded option.");
  const detail={...focus,option,name,...d.rows[row].options[option]};
  if(show==="trial"){
    if(plan.kind!=="system")return fail("Only a system study has a continuous trial.");
    return {...detail,plan:trial(plan,p.rows[row].at,option)};
  }
  return {...detail,...page(p.limits.map((limit,k)=>({limit,excess:p.rows[row].values[name][k+1],
    ...r.cases?.[row]?.[option]?.[k]})))};
}
