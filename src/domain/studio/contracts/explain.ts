import {parseUnit,sameUnit} from "@/domain/dynamics/units";
import {fail,join,portClause,type PortClause} from "../format";
import {one,zero,type Q} from "../invariance/fraction";
import {constant,scale,sum,type Work} from "../invariance/polynomial";
import {values,places,substitute,type Layer,type Form,type Forms} from "./model";
import {finding,type Analysis,type Check,type Node} from "./study";
import {Effort,space} from "./space";

type Contribution={
  model:Layer;amount:Q;direction:Form;actual:Form;seen:Q;fit:Q;
};
export type Difference={
  at:Map<string,Q>;direct:Q;parts:Contribution[];
};

/** Eliminate visible outputs in reverse dependency order. Each term
 * measures the exact loss from substituting that child's response at
 * the selected point. The terms telescope, including negative offsets. */
export function explain(node:Node,row:Check,w:Work):Difference{
  const edge=row.boundary??fail("No port bound for "+row.id+".");
  const parts:Contribution[]=[];
  let f=new Map(edge.objective);
  const seen=edge.point;
  for(let i=node.model.branches.length-1;i>=0;i--){
    const b=node.model.branches[i],m=b.model;
    const direction:Form=new Map();
    let actual:Form=constant(zero),observed=zero;
    for(const p of m.outputs){
      const key=join(b.id,p.id);
      const v=f.get(key);
      if(!v)continue;
      direction.set(p.id,v);
      observed=observed.plus(seen.get(key)!.times(v));
      f.delete(key);
      actual=sum(actual,scale(m.actual.get(p.id)!,v,w),w);
    }
    if(!direction.size)continue;
    const fit=substitute(actual,b.feeds,w);
    f=sum(f,fit,w);
    const installed=values(fit,seen);
    parts.push({model:m,amount:observed.minus(installed),direction,actual,seen:observed,fit:installed});
  }
  const at=new Map(node.model.inputs.map(p=>[p.id,seen.get(p.id)!]));
  const direct=values(row.local.objective,at);
  const loss=parts.reduce((n,p)=>n.plus(p.amount),zero);
  if(values(f,at).cmp(direct)||edge.value.minus(direct).cmp(loss))
    fail("The component differences do not reconstruct the worst case.");
  return {at,direct,parts};
}

export type Suggestion={
  source:string;definition:string;from:string;copies:number;
  clause:PortClause;excludes:string;active:string[];
};
const termsOf=(form:Form)=>Object.fromEntries(places(form).sort().map(k=>[k,form.get(k)!.toString()]));
function proposal(candidate:Contribution,all:Node[],study:Analysis,row:Check,effort:Effort){
  const {direction,actual,model:m}=candidate;
  if(candidate.amount.n<=0n||m.provides.length>=32)return;
  // d · y ≤ d · F(x). Preserve the slope. Use an intercept large
  // enough for every installed occurrence, including local overrides.
  const terms=new Map(direction);
  for(const k of places(actual))terms.set(k,actual.get(k)!.neg());
  const touched=[...m.inputs,...m.outputs].filter(p=>terms.has(p.id));
  if(!touched.every(p=>sameUnit(parseUnit(touched[0].unit)!,parseUnit(p.unit)!)))return;
  const q={name:"Joint bound "+(1+m.provides.length),id:"proposed",
    max:zero,unit:touched[0].unit,lhs:terms};
  const copies=all.filter(n=>n.model.definition===m.definition);
  // Suggestions get their own bounded solve. A missing suggestion never
  // changes which obligations of the existing model were proved.
  let high:Q|undefined;
  const active:string[]=[];
  for(const {model:c} of copies){
    const env:Forms=new Map(c.actual);
    for(const p of c.inputs)env.set(p.id,new Map([[p.id,one]]));
    const lhs=substitute(terms,env,study.work);
    const v=space(c.name,c.inputs,c.requires,effort).peak({...q,lhs}).value;
    if(!high||v.cmp(high)>0){active.length=0;high=v;}
    if(!v.cmp(high))active.push(c.path);
  }
  const rejected=candidate.amount.plus(actual.get("")??zero).minus(high!);
  if(rejected.n<=0n)return;
  const parsed=portClause.safeParse({name:q.name,terms:termsOf(terms),max:high!.toString()});
  if(parsed.success)return {source:row.id,from:m.path,definition:m.definition,clause:parsed.data,
    copies:copies.length,excludes:rejected.toString(),active};
}

export function suggestions(study:Analysis){
  const choices:Suggestion[]=[];
  const differences=new Map<string,Difference>();
  const effort=new Effort();
  const all=Array.from(study.nodes.values());
  let limited=false;
  for(const row of study.checks){
    if(finding(row)!=="gap")continue;
    if(differences.size===32){limited=true;break;}
    const diff=explain(study.nodes.get(row.scope)!,row,study.work);
    differences.set(row.id,diff);
    // A demonstrated model failure needs investigation first. Making
    // promises stronger cannot repair the implementation.
    if(!study.top.direct)continue;
    const handled=new Set<string>();
    for(const part of diff.parts){
      const id=part.model.definition;
      if(handled.has(id))continue;
      if(choices.length>=16||effort.queries+2*all.length>2048){limited=true;break;}
      const next=proposal(part,all,study,row,effort);
      if(next){choices.push(next);handled.add(id);}
    }
  }
  return {choices,differences,limited,effort};
}
