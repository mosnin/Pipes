import {z} from "zod";
import {address,fail,identifier,within} from "../format";
import type {Installation} from "../modes/compile";

/** A shared condition is a relation, not an independent source of cases.
 * Each load gives one label per participating condition. The labels must agree
 * across all installations that mention it. Many loads can have the same label. */
const label=z.string().regex(/^[a-z][a-z0-9_]{0,23}$/);
const member=z.strictObject({path:z.union([address,z.literal("")]),states:z.array(label).min(1).max(6)});
export const drivers=z.array(z.strictObject({
  id:identifier,state:label.optional(),members:z.array(member).min(2).max(32)
})).min(1).max(10);

export const selectors=z.array(z.strictObject({
  id:identifier,definition:identifier,under:address.optional(),count:z.number().int().min(2).max(32),
  states:z.array(label).min(2).max(6),state:label.optional()
})).min(1).max(10);

/** A compact request is expanded before hashing. A changed installation
 * count must stop a grant holder from broadening a study accidentally. */
export function expand(units:Installation[],input:z.infer<typeof selectors>):Driver[]{
  return input.map(({id,definition,under,count,states,state})=>{
    const rows=units.filter(v=>v.definition===definition&&(!under||within(v.path,under)));
    if(rows.length!==count)fail("Expected "+count+" installations for "+id+". Found "+rows.length+". Review the system revision.");
    const members=rows.map(({path})=>({path,states:[...states]}));
    return {id,members,...(state?{state}:{})};
  });
}

export type Driver=z.infer<typeof drivers>[number];
type Test={axis:number;codes:number[];fixed:number};
export type Rules=ReturnType<typeof compile>;

export function compile(units:Installation[],input:Driver[]){
  const names=new Set<string>(),byPath=new Map<string,Test[]>();
  const axes=input.map(({id,state,members},axis)=>{
    if(names.has(id))fail("Give each shared condition a distinct name.");
    names.add(id);
    const paths=new Set<string>(),labels=[...new Set(members[0].states)].sort();
    if(labels.length<2)fail("Use at least two different states in "+id+".");
    if(state&&!labels.includes(state))fail("Select a declared state for "+id+".");
    const fixed=state?labels.indexOf(state)+1:0;
    for(const {path,states} of members){
      if(paths.has(path))fail("Use each installation once in "+id+".");
      paths.add(path);
      const unit=units.find(t=>t.path===path);
      if(!unit)fail("Select installed startup plans for "+id+".");
      if(unit.spec.cases.length!==states.length)fail("Assign one state per load at "+(path||unit.name)+".");
      const codes=states.map(v=>labels.indexOf(v)+1);
      if(codes.includes(0)||new Set(codes).size!==labels.length)
        fail("Use the same state names at every installation in "+id+".");
      const list=byPath.get(path)??[];
      list.push({axis,codes,fixed});
      byPath.set(path,list);
    }
    return {id,labels,size:members.length};
  });
  return {byPath,axes};
}

export function assignments(paths:string[],rules:Rules){
  const totals=rules.axes.map(()=>0);
  const checks=paths.flatMap((path,i)=>(rules.byPath.get(path)??[]).map(test=>{
    ++totals[test.axis];
    return {...test,i};
  }));
  function code(cases:number[],explain=false){
    let value=0;
    for(const {axis,codes,fixed,i} of checks){
      // 1..6 fit in three bits. With ten conditions the unsigned value stays
      // below 2^30. A zero field means that this side supplies no label.
      const state=codes[cases[i]],previous=(value>>>(3*axis))&7;
      if(!state||fixed&&fixed!==state||previous&&previous!==state){
        if(explain)fail("This combination conflicts with "+rules.axes[axis].id+" at "+(paths[i]||"the root")+".");
        return -1;
      }
      value|=state<<(3*axis);
    }
    return value;
  }
  return {totals,code};
}

export function explain(units:Installation[],cases:number[],input:Driver[]){
  const rules=compile(units,input);
  const tag=assignments(units.map(t=>t.path),rules).code(cases,true);
  return rules.axes.map(({id,labels},i)=>({id,state:labels[((tag>>>(3*i))&7)-1]}));
}
