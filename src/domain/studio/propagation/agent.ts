import {z} from "zod";
import {parse} from "../../cloud/plan";
import type {Assembly} from "../assemble";
import {fail,propagationSchema} from "../format";
import {releaseId} from "../release";
import {rational} from "../contracts/model";
import {effects} from "./detail";
import {coordinates} from "./study";
import {choice,review,stamp} from "./record";

const query=z.strictObject({
  show:z.enum(["summary","coordinates","states","inputs","options","forecast","effects","trace","counter","proof"]).default("summary"),
  plan:propagationSchema.optional(),choice:choice.optional(),expected:stamp.optional(),
  state:z.number().int().min(0).max(95).optional(),option:z.number().int().min(0).max(11).optional()
});
export async function inspectPropagation(a:Assembly,value:unknown,offset=0,limit=8){
  const q=parse(query,value),{show,state,option}=q;
  const base=await releaseId(a.book);
  const note={base,draft_only:true,external_action_authorized:false};
  const page=<T>(rows:T[])=>{
    const items=rows.slice(offset,offset+Math.min(12,limit)),next=offset+items.length;
    return {total:rows.length,items,...(next<rows.length?{next}:{})};
  };
  if((state!==undefined)!==["trace","effects"].includes(show))fail("Use a state index for effects and trace only.");
  if((option!==undefined)!==(show==="forecast"))fail("Use an option index with forecast only.");
  if(show==="coordinates"){
    if(q.plan||q.choice||q.expected)fail("List coordinates on the original system.");
    return {...note,...page(coordinates(a).map(({id,path,unit,name,owner})=>({id,path,unit,name,owner})))};
  }
  if(show!=="summary"&&!q.expected)fail("Supply expected from the propagation summary.");
  const {proof:r}=await review(a,q.plan,q.choice);
  if(q.expected&&q.expected!==r.expected)fail("The propagation evidence changed.");
  const head={...note,source:r.source,expected:r.expected};
  if(show==="summary"){
    const summary={...head,status:r.status,states:r.coordinates.length,unit:r.unit};
    if(r.mode==="obstruction")return {...summary,index:r.obstruction.index,signed_witness:!!r.signs};
    const choice=r.options.flatMap((x,i)=>x.actual&&x.value!==undefined&&!x.reason?[{index:i,t:rational(x.actual)}]:[])
      .sort((a,b)=>a.t.cmp(b.t))[0]?.index;
    const {env,clock}=r;
    return {...summary,checked:env.checked,breaches:env.breached.length,open:env.open.length,
      decay:r.decay,safe_scale:env.upper.multiple??null,steady_scale:env.lower.multiple??null,
      ...(clock?.safeUntil?{safe_through:clock.safeUntil}:{}),
      ...(clock?.hit?{exceeds_by:clock.hit.by,first_witness_state:clock.hit.index}:{}),
      options:r.options.length,...(choice===undefined?{}:{suggestion:{option:choice,expected:r.expected}})};
  }
  if(show==="inputs")return {...head,options:r.plan.options,...page(r.plan.loads)};
  if(show==="proof")return {...head,...page(r.pivots.map((pivot,i)=>({id:i,pivot,
    sign:r.signs?.[i],...(r.mode==="response"?{weight:r.env.states[i].weight}:{} )})))};
  if(show==="counter"){
    if(r.mode!=="obstruction")fail("No failed contraction pivot.");
    const {state,rate}=r.obstruction;
    return {...head,kind:r.status,...page(state.map((v,i)=>({id:i,state:v,rate:rate[i],sign:r.signs?.[i]})))};
  }
  if(r.mode!=="response")fail("No contraction proof. Inspect the counter direction.");
  if(show==="states")return {...head,...page(r.env.states.map(({index,status,rate,limit,high,floor,returned,multiplier,margin})=>
    ({id:index,path:r.coordinates[index].path,status,rate,limit,high,floor,margin,returned,multiplier})))};
  if(show==="options")return {...head,...page(r.options.map(({path,to,from,value,row,reason,step,required},i)=>
    ({option:i,path,from,to,row,value,reason,step,required})))};
  if(show==="forecast"){
    const change=r.options[option!]??fail("Unknown option index.");
    if(!change.end)fail(change.reason??"Unavailable endpoint.");
    return {...head,...page(r.env.states.map(({index,high,limit})=>({id:index,high,limit,endpoint:change.end![index],
      proposal:change.forecast?.[index]})))};
  }
  const id=state!;
  if(!r.coordinates[id])fail("Unknown feedback state.");
  if(show==="effects")return {...head,state:id,...page(effects(r,id))};
  const clock=r.clock??fail("No active monitored states.");
  const column=clock.active.indexOf(id);
  if(column<0)fail("Choose a monitored state with a positive envelope.");
  return {...head,state:id,peak:r.env.bound[id],attainable:clock.attainable,
    ...page(clock.samples.map(x=>({at:x.at,relative:x.values[column]})))};
}
