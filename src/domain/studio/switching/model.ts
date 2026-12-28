import {z} from "zod";
import type {Assembly} from "../assemble";
import {address,fail,switchingSchema,type Switching} from "../format";
import {decimal} from "../invariance/fraction";
import {Budget} from "../stability/integer";
import {equilibrium,spectrum,state} from "../stability/linear";
import {family} from "../stability/model";
import {sub} from "../stability/range";
import {includes} from "../stability/solve";
import {confirm} from "../stability/trace";
import {enclose,Meter} from "./interval";

export const scopeSchema=z.union([z.literal(""),address]);
export const problemSchema=z.strictObject({plan:switchingSchema.optional(),scope:scopeSchema.default("")});
export type Problem=z.input<typeof problemSchema>;
export function initial(a:Assembly):Switching{
  const key=a.controls.keys().next().value;
  const value=key?a.controls.get(key)??0:0;
  return a.book.switching??{modes:[
    {id:"first",name:"First",settings:key?{[key]:value}:{},hold:1,next:["second"]},
    {id:"second",name:"Second",settings:key?{[key]:value}:{},hold:1,next:["first"]}
  ]};
}
export function build(a:Assembly,input:Problem={}){
  const parsed=problemSchema.safeParse(input);
  if(!parsed.success)fail("Check the switching plan. "+parsed.error.issues.slice(0,2).map(i=>i.message).join(" "));
  const {scope}=parsed.data;
  const plan=parsed.data.plan??a.book.switching;
  if(!plan)fail("Choose regimes and allowed handoffs before checking switching.");
  if(!a.scopes.has(scope))fail("Choose a switching boundary that exists in this system.");
  const first=family(a,plan.modes[0].settings);
  const {coordinates,unit}=first;
  const names=Array.from(a.scopes.values()).flatMap(s=>{
    const size=coordinates.filter(c=>includes(c.owner,s.path)).length;
    return size?[{path:s.path,name:s.name,size}]:[];
  });
  const ids=coordinates.flatMap((c,i)=>includes(c.owner,scope)?[i]:[]);
  if(!ids.length||ids.length>10)fail("Check a boundary with one to ten states including lag stages.");
  const states=ids.map(i=>coordinates[i]);
  const meter=new Meter(),budget=new Budget();
  const modes=plan.modes.map(({id,name,settings,next,hold},i)=>{
    const f=i?family(a,settings):first;
    if(f.coordinates.some((c,j)=>c.path!==coordinates[j]?.path)||f.coordinates.length!==coordinates.length)
      fail("Keep the same state coordinates in each regime.");
    const entire=f.at(f.value);
    // Reject any discrepancy with the ordinary ODE interpreter.
    confirm(a,{...entire,coordinates,plan:{settings}});
    const matrix=sub(entire.matrix,ids),offset=ids.map(j=>entire.offset[j]);
    const counts=spectrum(matrix,budget);
    const fixed=scope?undefined:equilibrium(matrix,offset,budget);
    return {id,name,hold:decimal(hold),settings,next:next.map(to=>plan.modes.findIndex(m=>m.id===to)),
      matrix,fixed,offset,counts,verdict:state(counts),a:enclose(matrix)};
  });
  const commonOrigin=modes.every(m=>m.offset.every(v=>!v.n));
  const transitions=modes.flatMap((m,i)=>m.next.map(j=>({i,j})));
  return {plan,scope,unit,states,names,commonOrigin,modes,transitions,meter};
}
export type Model=ReturnType<typeof build>;
