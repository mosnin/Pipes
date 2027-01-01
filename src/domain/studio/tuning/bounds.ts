import {z} from "zod";
import type {Assembly} from "../assemble";
import {address,BOUNDS,fail,join} from "../format";
import {type Result,unitOf,type Settings} from "../evaluate";
import {finite} from "../adjoint/selection";

const axis=z.strictObject({path:address,down:z.number().nonnegative(),up:z.number().nonnegative(),
  together:z.boolean().default(false)}).refine(s=>s.down>0||s.up>0);
const target=z.strictObject({goal:z.number().int().min(0).max(BOUNDS.measures-1),
  min:z.number().optional(),max:z.number().optional()}).refine(s=>s.min!==undefined||s.max!==undefined);
const holdout=z.strictObject({name:z.string().trim().min(1).max(64),values:z.array(z.strictObject({
  path:address,value:z.number()})).min(1).max(16)});
export const grid=z.strictObject({
  factors:z.array(z.strictObject({path:address,values:z.array(z.number().finite()).min(1).max(17)})).min(1).max(6),
  refinements:z.number().int().min(0).max(4).default(2)
});
export const schema=z.strictObject({
  challenge:grid.optional(),stability:z.enum(["observe","required"]).optional(),
  settings:z.array(axis).min(1).max(12),targets:z.array(target).max(16).default([]),
  design:z.array(holdout).max(4).default([]),reserved:z.array(holdout).max(8).default([]),rounds:z.number().int().min(1).max(32).default(12)
});
export type Request=z.input<typeof schema>;
export type Spec=z.output<typeof schema>;

export function available(a:Assembly){
  const discrete=new Set<string>();
  for(const s of a.scopes.values())for(const r of s.definition.reservations??[])
    if(typeof r.own==="string")discrete.add(join(s.path,r.own));
  return Array.from(a.controls,([path,value])=>{
    const v=a.variables.get(path)!;
    return {path,value,unit:unitOf(a,path),name:v.part.name,integer:discrete.has(path),
      family:join(a.scopes.get(v.owner)!.definition.id,v.part.id)};
  });
}

export function dimensions(a:Assembly,s:Spec){
  const choices=available(a),claimed=new Set<string>();
  return s.settings.map(v=>{
    const ref=choices.find(d=>d.path===v.path);
    if(!ref)fail("Choose an installed constant that is not driven by another input. Check "+v.path+".");
    const members=v.together?choices.filter(x=>x.family===ref.family):[ref];
    const scale=Math.max(v.down,v.up);
    for(const d of members){
      if(claimed.has(d.path))fail("Two settings would change "+d.path+". Select it only once.");
      if(d.integer)fail("Select continuous settings only. Reserve resources using integer changes in Sensitivity.");
      for(const delta of [-v.down,v.up]){
        const value=finite(d.value+delta);
        if(delta&&value===d.value)fail("The proposed range is below numerical resolution at "+d.path+".");
      }
      claimed.add(d.path);
    }
    return {...v,name:ref.name,unit:ref.unit,value:ref.value,members,scale};
  });
}
export type Axis=ReturnType<typeof dimensions>[number];

/** Each coordinate is a fraction of the larger of the two signed
 * allowances, relative to the original installation on every iteration. */
export function settingsAt(axes:Axis[],position:number[]){
  const changes:Settings={},deltas:number[]=[];
  for(const [i,a] of axes.entries()){
    const delta=Math.max(-a.down,Math.min(a.up,finite(position[i]*a.scale)));
    deltas.push(delta);
    if(!delta)continue;
    for(const d of a.members){
      const value=finite(d.value+delta);
      if(value===d.value)fail("A change would round away on "+d.path+".");
      changes[d.path]=value;
    }
  }
  return {changes,deltas};
}

export function challenges(a:Assembly,s:Spec,axes:Axis[]){
  const used=new Set(axes.flatMap(x=>x.members.map(d=>d.path)));
  const names=new Set(["base",...(a.book.scenarios??[]).map(d=>d.id.toLowerCase())]),seen=new Set<string>();
  const cases=[...s.design,...s.reserved].map(({name,values})=>{
    if(names.has(name.toLowerCase()))fail("Give each case a unique name.");
    names.add(name.toLowerCase());
    const changes:Settings={};
    for(const {path,value} of values){
      if(!a.controls.has(path)||a.controls.get(path)===value)fail("Each case input must change an adjustable setting.");
      if(used.has(path)||Object.hasOwn(changes,path))fail("Keep case inputs separate from tuned settings and other overrides.");
      changes[path]=value;
    }
    const key=JSON.stringify(Object.entries(changes).sort(([a],[b])=>a<b?-1:a>b?1:0));
    if(seen.has(key))fail("Keep every case distinct. A design case cannot also serve as a reserved test.");
    seen.add(key);
    return {name,changes};
  });
  return {design:cases.slice(0,s.design.length),reserved:cases.slice(s.design.length)};
}

export function limits(a:Assembly,s:Spec){
  const edits=new Map(s.targets.map(x=>[x.goal,x]));
  if(edits.size!==s.targets.length||s.targets.some(x=>!a.goals[x.goal]))
    fail("Select distinct existing measurements.");
  const checks=a.goals.flatMap((r,goal)=>{
    const e=edits.get(goal),min=e?.min??r.min,max=e?.max??r.max;
    if(min===undefined&&max===undefined)return [];
    if((r.min!==undefined&&min!==undefined&&min<r.min)||(r.max!==undefined&&max!==undefined&&max>r.max))
      fail("Tuning can tighten the bounds on "+r.name+" but cannot relax them.");
    if(min!==undefined&&max!==undefined&&min>max)fail("Check the requested range for "+r.name+".");
    return [{goal,min,max,custom:!!e}];
  });
  if(!checks.length)fail("Set a limit for at least one saved measurement.");
  return checks;
}
export function requirements(base:Result,planned:ReturnType<typeof limits>){
  return planned.map(({goal,min,max,custom})=>{
    const r=base.readings[goal];
    const size=Math.max(Math.abs(min??0),Math.abs(max??0))||Math.abs(r.value)||1;
    return {goal,min,max,scale:size,name:r.name,path:r.variable,unit:r.unit,custom};
  });
}
export type Requirement=ReturnType<typeof requirements>[number];

export function values(checks:Requirement[],r:Pick<Result,"readings">,condition=0){
  return checks.map(({goal,min,max,scale})=>{
    const {value,at}=r.readings[goal];
    const lower=min===undefined?-Infinity:finite((min-value)/scale);
    const upper=max===undefined?-Infinity:finite((value-max)/scale);
    const pass=(min===undefined||value>=min)&&(max===undefined||value<=max);
    return {goal,condition,value,at,pass,side:lower>upper?"min" as const:"max" as const,score:Math.max(lower,upper)};
  });
}
export type Observation=ReturnType<typeof values>[number];

export function worst(rows:Observation[]){
  return rows.reduce((a,b)=>a.score>=b.score?a:b);
}
