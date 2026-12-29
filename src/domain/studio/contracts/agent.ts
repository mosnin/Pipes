import {z} from "zod";
import {parse} from "../../cloud/plan";
import {type Assembly} from "../assemble";
import {fail,identifier} from "../format";
import {releaseId} from "../release";
import {contractEdit,preview,stamp} from "./change";
import {certify,sides,type Observation,type Proof} from "./proof";

const schema=z.strictObject({
  show:z.enum(["summary","refinements","ports","clauses","nodes","checks","proposals","limit","point","support","difference"]).default("summary"),
  definition:identifier.optional(),
  check:z.string().regex(/^k[1-9][0-9]{0,3}$/).optional(),
  side:z.enum(sides).optional(),
  expected:stamp.optional(),
  edit:contractEdit.optional()
});
const save=z.strictObject({edit:contractEdit,checked:stamp});
export async function recordedContract(a:Assembly,value:unknown){
  const q=parse(save,value);
  const {next,proof}=await preview(a,q.edit);
  if(proof.expected!==q.checked)fail("The port obligations changed. Inspect the candidate again before saving.");
  return next;
}

function compact(x:Observation){
  return {id:x.id,scope:x.scope,part:x.part,role:x.role,status:x.status,name:x.rule.name,
    unit:x.rule.unit,limit:x.rule.max,margin:[x.boundary?.margin??null,x.local.margin,x.installed.margin]};
}
function first(r:Proof){
  return r.checks.find(x=>x.status===r.status)??r.checks[0];
}
export async function inspectContracts(a:Assembly,input:unknown,offset=0,limit=8){
  const q=parse(schema,input),{show}=q;
  const note={draft_only:true,external_action_authorized:false};
  const page=<T>(rows:T[])=>{
    const items=rows.slice(offset,offset+Math.min(12,limit)),n=offset+items.length;
    return {total:rows.length,items,...(n<rows.length?{next:n}:{})};
  };
  const detail=["limit","point","support","difference"].includes(show);
  const specific=["limit","point","support"].includes(show);
  const declarations=show==="ports"||show==="clauses";
  if(!!q.check!==detail||!!q.side!==specific)fail("Supply check for detail pages and side for limit, point or support only.");
  if(!declarations&&q.definition)fail("Use definition with ports or clauses only.");
  if(declarations){
    if(q.edit||q.expected)fail("Read the current declaration before testing an edit.");
    const source=await releaseId(a.book);
    const list=a.book.definitions.filter(d=>!q.definition||d.id===q.definition);
    if(!list.length)fail("Unknown component definition.");
    if(show==="ports")return {source,...note,...page(list.flatMap(d=>{
      const copy=Array.from(a.scopes.values()).find(s=>s.definition.id===d.id);
      return (copy?.ports??d.ports).map(p=>({definition:d.id,id:p.id,kind:p.kind,unit:p.unit??null,
        range:d.portContract?.ranges[p.id]??null}));
    }))};
    return {source,...note,...page(list.flatMap(d=>(["requires","provides"] as const).flatMap(role=>
      (d.portContract?.[role]??[]).map(p=>({definition:d.id,role,...p})))))};
  }
  if(show!=="summary"&&!q.expected)fail("Supply expected from the contract summary.");
  const change=q.edit?await preview(a,q.edit):undefined;
  const r=change?.proof??await certify(a);
  const track=change?.track;
  if(q.expected&&q.expected!==r.expected)fail("Port evidence changed. Read a new summary.");
  const head={expected:r.expected,...note};
  if(show==="refinements"){
    if(!track)fail("Pass the refinement edit used for the checked summary.");
    return {...head,stop:track.stop,limit:track.limit,solves:track.totals.solves,
      ...page(track.steps.map((s,i)=>({step:i+1,check:s.check,scope:s.scope,subject:s.subject,
        unit:s.unit,before:s.before,after:s.after,limit:s.max,definition:s.definition,clause:s.clause,
        copies:s.copies,gaps:s.counts.gap,total:s.total})))};
  }
  if(show==="summary")return {...head,
    ...(track?{refinement:{stop:track.stop,steps:track.steps.length,solves:track.totals.solves}}:{}),source:r.source,status:r.status,counts:r.counts,
    installed:r.installed,direct:r.direct,composed:r.composed,
    components:r.nodes.length,checks:r.checks.length,proposals:r.proposals.length,
    suggestions_limited:r.limited,first:compact(first(r)),
    ...(r.proposals.length?{edit:{proposal:r.proposals[0].id,expected:r.expected},refine_limit:16}:{}),
    scope:"static_affine",margins:sides};
  if(show==="nodes")return {...head,...page(r.nodes.map(({name,path,definition,installed,composed,direct,count})=>
    ({name,path,definition,installed,composed,direct,count})))};
  if(show==="checks")return {...head,margins:sides,...page(r.checks.map(compact))};
  if(show==="proposals")return {...head,...page(r.proposals)};
  const selected=r.checks.find(x=>x.id===q.check)??fail("Unknown port obligation.");
  if(show==="difference"){
    const d=selected.difference??fail("Choose an explained contract gap.");
    return {...head,check:q.check,concrete:d.direct,...page(d.parts)};
  }
  const bound=selected[q.side!]??fail("A prerequisite for this port bound was not established.");
  const detailHead={...head,check:q.check,side:q.side};
  if(show==="point")return {...detailHead,...page(Object.entries(bound.point))};
  if(show==="support")return {...detailHead,...page(bound.support)};
  return {...detailHead,rule:selected.rule,objective:bound.objective,value:bound.value,margin:bound.margin,
    coordinates:Object.keys(bound.point).length,terms:bound.support.length};
}
