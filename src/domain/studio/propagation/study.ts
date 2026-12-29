import {type Assembly} from "../assemble";
import {fail,propagationSchema,type Propagation} from "../format";
import {decimal} from "../invariance/fraction";
import {family} from "../stability/model";
import {resolve} from "./matrix";
import {envelopes} from "./limits";
import {transient} from "./clock";
import {option} from "./tune";

export const coordinates=(a:Assembly)=>describe(a,family(a,{}).coordinates);
function describe(a:Assembly,items:ReturnType<typeof family>["coordinates"]){
  return items.map((v,i)=>{
    const owner=a.scopes.get(v.owner);
    return {id:i,...v,scope:owner?.name??v.owner,definition:owner?.definition.id};
  });
}
export function problem(a:Assembly,raw?:Propagation){
  const result=propagationSchema.safeParse(raw??a.book.propagation);
  if(!result.success)fail("Specify a nonnegative rate for each selected state and an optional nonnegative deviation limit.");
  const plan=result.data;
  const f=family(a,{});
  const states=describe(a,f.coordinates);
  const names=new Set(states.map(x=>x.path));
  for(const {state} of plan.loads)
    if(!names.delete(state))fail("Unknown or repeated state "+state+". Check the current stock and lag paths.");
  if(new Set(plan.options.map(x=>x.path)).size!==plan.options.length)
    fail("Use a setting once in the list of changes.");
  const rows=states.map(s=>plan.loads.find(item=>item.state===s.path));
  const rates=rows.map(x=>decimal(x?.rate??0));
  const limits=rows.map(x=>x?.limit===undefined?undefined:decimal(x.limit));
  const {matrix,offset}=f.at(f.value);
  return {f,plan,states,matrix,offset,rates,limits};
}
export function study(a:Assembly,raw?:Propagation){
  const {f,plan,states,matrix,offset,rates,limits}=problem(a,raw);
  const r=resolve(matrix);
  const base={plan,coordinates:states,unit:f.unit,matrix,pivots:r.pivots,signs:r.signs};
  if(r.kind==="obstruction")return {...base,mode:"obstruction" as const,
    status:r.signs?"nondecaying" as const:"unproved" as const,obstruction:{index:r.index,state:r.state,rate:r.rate}};
  const env=envelopes(matrix,r,rates,limits);
  const duration=decimal(a.book.time.stop).minus(decimal(a.book.time.start));
  const clock=transient(matrix,r,env,duration);
  const options=plan.options.map(change=>option(a,matrix,offset,r,env,change));
  return {...base,mode:"response" as const,status:env.status,decay:r.decay,env,clock,
    comparison:r.g,signed:r.signed,options};
}
export type Analysis=ReturnType<typeof study>;
