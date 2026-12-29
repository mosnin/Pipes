import type {Assembly} from "../assemble";
import {fail,join} from "../format";
import {variable} from "../invariance/polynomial";
import {compileContracts,limits,qualify,ports,replace,type Axis,type Forms,type Layer,type Rule} from "./model";
import {Effort,space,type Bound,type Space} from "./space";

export type Check={
  id:string;scope:string;part:string;role:"requires"|"provides";
  rule:Rule;boundary?:Bound;local:Bound;installed:Bound;
};
export type Finding="violation"|"local"|"gap"|"blocked"|"verified";
export function finding({boundary,local,installed}:Check):Finding{
  if(installed.margin.n<0n)return "violation";
  if(local.margin.n<0n)return "local";
  if(!boundary)return "blocked";
  return boundary.margin.n<0n?"gap":"verified";
}
export type Node={
  model:Layer;own:Space;rootInputs:Forms;checks:Check[];
  direct:boolean;composed:boolean;installed:boolean;
};
const given=(m:Layer)=>[...limits(m.inputs),...m.requires];
const promised=(m:Layer)=>[...limits(m.outputs),...m.provides];

/**
 * The three calculations compare the same obligation on different domains.
 * Boundary treats each admitted child as a relation, local uses its actual
 * equations, installed substitutes all ancestor bindings and shares inputs.
 * A child's guarantees can never discharge that child's own requirements.
 */
export function checkContracts(a:Assembly){
  const {root,work}=compileContracts(a);
  const budget=new Effort();
  const nodes=new Map<string,Node>();
  const checks:Check[]=[];
  const outside=space(root.name,root.inputs,root.requires,budget);
  function check(m:Layer,rootInputs:Forms):Node{
    const own=m===root?outside:space(m.name+" ("+m.path+")",m.inputs,m.requires,budget);
    const node:Node={model:m,own,rootInputs,checks:[],direct:true,composed:true,installed:true};
    nodes.set(m.path,node);
    let domain=own;
    const axes:Axis[]=[...m.inputs],extra:Rule[]=[...m.requires];
    function obligation(rule:Rule,part:string,role:Check["role"],visible:Forms,actual:Forms){
      const x=qualify(rule,"",visible,work),y=qualify(rule,"",actual,work);
      const boundary=domain.available(x)?domain.peak(x):undefined;
      const local=!m.branches.length&&boundary?boundary:own.peak(y);
      const installed=m===root?local:outside.peak(qualify(y,"",rootInputs,work));
      if(boundary&&boundary.value.cmp(local.value)<0)
        fail("The port bound excluded an installed component response. Check "+m.name+".");
      node.direct&&=local.margin.n>=0n;
      node.composed&&=!!boundary&&boundary.margin.n>=0n;
      node.installed&&=installed.margin.n>=0n;
      const row:Check={id:"k"+(checks.length+1),scope:m.path,part,role,rule,boundary,local,installed};
      node.checks.push(row);
      checks.push(row);
      if(checks.length>1024)fail("Check at most 1,024 input and output obligations at a time.");
      return row;
    }

    for(const b of m.branches){
      const child=check(b.model,replace(b.actual,rootInputs,work));
      node.direct&&=child.direct;
      node.composed&&=child.composed;
      node.installed&&=child.installed;
      let admitted=child.direct;
      for(const row of given(b.model)){
        const r=obligation(row,b.model.path,"requires",b.feeds,b.actual);
        admitted&&=!!r.boundary&&r.boundary.margin.n>=0n;
      }
      if(!admitted)continue;
      const assignment=new Map(b.feeds);
      for(const p of b.model.outputs){
        const id=join(b.id,p.id);
        axes.push({...p,id,name:b.model.name+" · "+p.name});
        assignment.set(p.id,variable(id));
      }
      for(const rule of b.model.provides){
        const row=qualify(rule,b.id,assignment,work);
        extra.push({...row,name:b.model.name+" · "+row.name});
      }
      domain=space(m.name+" after "+b.model.name,axes.slice(),extra.slice(),budget);
    }
    const inputs=ports(m.inputs);
    const visible=new Map([...inputs,...m.visible]),actual=new Map([...inputs,...m.actual]);
    for(const r of promised(m))obligation(r,m.path,"provides",visible,actual);
    return node;
  }

  const top=check(root,ports(root.inputs));
  const counts={violation:0,local:0,gap:0,blocked:0,verified:0};
  for(const row of checks)counts[finding(row)]++;
  const status:Finding=counts.violation?"violation":counts.local?"local":counts.gap?"gap":counts.blocked?"blocked":"verified";
  return {top,nodes,checks,root,counts,status,budget,work};
}
export type Analysis=ReturnType<typeof checkContracts>;
