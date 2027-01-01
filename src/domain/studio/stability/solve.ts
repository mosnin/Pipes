import {z} from "zod";
import type {Assembly} from "../assemble";
import {address,fail} from "../format";
import {decimal,type Q} from "../invariance/fraction";
import {Budget} from "./integer";
import {equilibrium,spectrum,total} from "./linear";
import {family} from "./model";
import {components,regions,sub} from "./range";

const boundary=z.union([z.literal(""),address]);
export const planSchema=z.strictObject({
  scope:boundary.default(""),
  keep:z.array(z.union([z.literal("@"),address])).min(1).max(96).optional(),
  settings:z.record(address,z.number()).refine(s=>Object.keys(s).length<=96).default({}),
  sweep:z.strictObject({path:address,lo:z.number(),hi:z.number()}).optional()
});
export type Plan=z.output<typeof planSchema>;
export const includes=(owner:string,path:string)=>!path||owner===path||owner.startsWith(path+".");
export function initial(a:Assembly):Plan{
  return planSchema.parse(a.book.root==="handoff"&&a.controls.has("phase")?{sweep:{path:"phase",lo:0,hi:1}}:
    a.book.root==="regulator"&&a.controls.has("gain")?{sweep:{path:"gain",lo:0,hi:16}}:{});
}
function parse(a:Assembly,raw?:unknown){
  if(raw===undefined)return initial(a);
  const s=planSchema.safeParse(raw);
  if(!s.success)return fail("Check the stability plan. "+s.error.issues.slice(0,3).map(q=>q.path.join(".")+" "+q.message).join(" / "));
  return s.data;
}
type Block={ids:number[]}&ReturnType<typeof spectrum>;
function analyzer(matrix:Q[][],meter:Budget){
  const cache=new Map<string,Block>();
  return (ids:number[])=>{
    const blocks=components(matrix,ids).map(group=>{
      const key=group.join("/");
      let row=cache.get(key);
      if(!row){
        row={ids:group,...spectrum(sub(matrix,group),meter)};
        cache.set(key,row);
      }
      return row;
    });
    return {blocks,...total(blocks)};
  };
}

/** A scope means keeping state deviations inside the scope, with the others
 * fixed at zero. All algebraic paths still run. The result is a principal
 * submatrix, not the equations of an unplugged copy of the subsystem. */
export function analyze(a:Assembly,raw?:unknown){
  const plan=parse(a,raw);
  const scope=a.scopes.get(plan.scope)??fail("Choose an existing stability scope.");
  const f=family(a,plan.settings,plan.sweep?.path);
  const {coordinates,unit}=f;
  const {matrix,offset}=f.at(f.value);
  const meter=new Budget();
  const inspect=analyzer(matrix,meter);
  const indices=coordinates.map((_,i)=>i);
  const inside=(path:string)=>indices.filter(i=>includes(coordinates[i].owner,path));
  const owned=indices.filter(i=>coordinates[i].owner===scope.path);
  const groups=[{path:"@",name:"Local states",ids:owned},
    ...[...scope.children.values()].map(({path,name})=>({path,name,ids:inside(path)}))].filter(g=>g.ids.length);
  if(!groups.length)fail("This boundary contains no stocks or lag states.");
  const keep=plan.keep??groups.map(g=>g.path);
  if(new Set(keep).size!==keep.length||keep.some(key=>!groups.some(g=>g.path===key)))
    fail("Choose each direct child or local state group once.");
  const ids=groups.filter(g=>keep.includes(g.path)).flatMap(g=>g.ids).sort((a,b)=>a-b);
  const tree=[...a.scopes.values()].flatMap(item=>{
    const ids=inside(item.path);
    if(!ids.length)return [];
    const {decaying,growing,axis}=inspect(ids);
    return [{path:item.path,name:item.name,ref:item.definition.id,ids,growing,decaying,axis}];
  });
  const selected=inspect(ids);
  // Instability of a principal block need not persist under composition.
  // Check all nonempty subsets, including supersets of a failing subset.
  const exhaustive=groups.length<=6;
  const masks=exhaustive?Array.from({length:(1<<groups.length)-1},(_,i)=>i+1):[];
  const counts=masks.map(mask=>{
    const parts=groups.filter((_,i)=>mask&(1<<i));
    const {decaying,growing,axis}=inspect(parts.flatMap(q=>q.ids).sort((a,b)=>a-b));
    return {mask,paths:parts.map(p=>p.path),decaying,growing,axis};
  });
  const subsets=counts.map(row=>({...row,minimal:!!(row.growing+row.axis)&&!counts.some(other=>
    row.mask!==other.mask&&(row.mask&other.mask)===other.mask&&(other.growing+other.axis)>0)}));
  const range=plan.sweep?regions(sub(f.matrix,ids),sub(f.slope,ids),decimal(plan.sweep.lo),decimal(plan.sweep.hi),meter):undefined;
  const fixed=equilibrium(matrix,offset,meter);
  return {plan,coordinates,unit,matrix,offset,fixed,tree,groups,ids,selected,exhaustive,subsets,range,
    ...(range?{setting:f.value,base:sub(f.matrix,ids),slope:sub(f.slope,ids)}:{}),work:meter.work};
}
export type Analysis=ReturnType<typeof analyze>;
