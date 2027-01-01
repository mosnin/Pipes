import {compile,type Compiled} from "@/domain/dynamics/compile";
import {references} from "@/domain/dynamics/expr";
import {parseUnit,sameUnit} from "@/domain/dynamics/units";
import type {Assembly,Scope} from "../assemble";
import {fail,join,type PortClause} from "../format";
import {Q,decimal,one,zero} from "../invariance/fraction";
import {constant,expression,scale,sum,variable,Work,type Poly} from "../invariance/polynomial";

export type Form=Poly;
export type Forms=Map<string,Form>;
export type Axis={id:string;name:string;unit:string;path:string;lo:Q;hi:Q};
export type Rule={id:string;name:string;unit:string;lhs:Form;max:Q};
export type Branch={id:string;model:Layer;feeds:Forms;actual:Forms};
export type Layer={
  path:string;name:string;definition:string;
  inputs:Axis[];outputs:Axis[];requires:Rule[];provides:Rule[];
  branches:Branch[];visible:Forms;actual:Forms;
};
export const rational=(s:number|string)=>{
  if(typeof s==="number")return decimal(s);
  const [n,d="1"]=s.split("/");
  return new Q(BigInt(n),BigInt(d));
};
const checked=(p:Form,title:string)=>{
  if([...p.keys()].some(k=>k.includes("*")))fail(title+" must be affine in its public signals.");
  return p;
};
export function places(p:Form){
  return Array.from(p.keys()).filter(Boolean);
}
export function substitute(form:Form,env:Forms,w:Work){
  let answer=constant(form.get("")??zero);
  for(const name of places(form)){
    const p=env.get(name)??fail("Missing public value for "+name+".");
    answer=sum(answer,scale(p,form.get(name)!,w),w);
  }
  return answer;
}
export function replace(forms:Forms,env:Forms,w:Work):Forms{
  return new Map(Array.from(forms,([name,f])=>[name,substitute(f,env,w)]));
}
export function values(form:Form,point:Map<string,Q>){
  let out=form.get("")??zero;
  for(const key of places(form))out=out.plus(form.get(key)!.times(point.get(key)??fail("Missing "+key+" in the assignment.")));
  return out;
}
export function ports(axes:Axis[]):Forms{
  return new Map(axes.map(p=>[p.id,variable(p.id)]));
}
export function qualify(r:Rule,id:string,env:Forms,w:Work):Rule{
  return {...r,id:join(id,r.id),lhs:substitute(r.lhs,env,w)};
}
export function limits(axes:Axis[]):Rule[]{
  return axes.flatMap(({id,name,lo,hi,unit})=>[
    {id:id+".min",name:name+" minimum",unit,lhs:new Map([[id,one.neg()]]),max:lo.neg()},
    {id:id+".max",name:name+" maximum",unit,lhs:variable(id),max:hi}
  ]);
}

function declaration(a:Assembly,s:Scope){
  const {path,name,definition:d}=s;
  const spec=d.portContract??fail("Declare a port contract for "+d.name+" before checking "+(path||"the root")+".");
  if(s.ports.length>32)fail("Use at most 32 public ports per contract.");
  const inputs:Axis[]=[],outputs:Axis[]=[];
  const seen=new Set<string>(),ids=new Set(Object.keys(spec.ranges));
  for(const p of s.ports){
    const key=join(path,p.binds);
    if(p.kind!=="info_in"&&p.kind!=="info_out")fail("Use information ports for "+name+". Check material transfers separately.");
    if(seen.has(key))fail("Expose each signal once. "+key+" is bound to multiple ports.");
    seen.add(key);
    if(p.kind==="info_in"&&a.variables.get(key)?.part.kind!=="constant")fail("Bind "+key+" to an adjustable constant.");
    if(!p.unit||!parseUnit(p.unit))fail("Declare the physical unit for "+p.name+" in "+name+".");
    if(!ids.delete(p.id))fail("Give port "+p.id+" a range in "+name+".");
    const [lo,hi]=spec.ranges[p.id];
    if(lo>hi)fail("Use ordered limits for "+p.id+" in "+name+".");
    (p.kind==="info_in"?inputs:outputs).push({id:p.id,name:p.name,unit:p.unit,path:key,lo:decimal(lo),hi:decimal(hi)});
  }
  if(ids.size)fail("Remove unknown port "+ids.values().next().value+" from "+name+".");
  if(!outputs.length)fail("Expose at least one output in "+name+".");
  const columns=new Map([...inputs,...outputs].map(p=>[p.id,p]));
  function rows(specs:PortClause[],provide:boolean):Rule[]{
    return specs.map(({name:title,terms,max},i)=>{
      const lhs=new Map<string,Q>();
      let unit:string|undefined,hasOutput=false;
      for(const [k,v] of Object.entries(terms).sort(([a],[b])=>a<b?-1:a>b?1:0)){
        const p=columns.get(k)??fail("Unknown port "+k+" in "+name+" · "+title+".");
        const coefficient=rational(v);
        if(!coefficient.n)fail("Remove the zero term on "+k+" in "+title+".");
        if(unit&&!sameUnit(parseUnit(unit)!,parseUnit(p.unit)!))fail("Use one unit within "+title+". Convert values in the model first.");
        unit??=p.unit;
        if(outputs.includes(p))hasOutput=true;
        lhs.set(k,coefficient);
      }
      if(!unit||provide!==hasOutput)fail(provide?"A guarantee must mention an output in "+title+".":"A requirement can only use inputs in "+title+".");
      return {id:(provide?"g":"r")+(i+1),name:title,lhs,max:rational(max),unit};
    });
  }
  return {path,name,definition:d.id,inputs,outputs,requires:rows(spec.requires??[],false),provides:rows(spec.provides??[],true)};
}

function layer(a:Assembly,c:Compiled,s:Scope,w:Work):Layer{
  const top=declaration(a,s);
  const children=Array.from(s.children,([id,scope])=>({id,model:layer(a,c,scope,w)}));
  const env:Forms=new Map(top.inputs.map(p=>[p.path,variable(p.id)]));
  const targets=new Set<string>();
  for(const {id,model:m} of children){
    for(const p of m.inputs)targets.add(p.path);
    for(const p of m.outputs)env.set(p.path,variable(join(id,p.id)));
  }
  // At this boundary the only visible results of a child are its named
  // outputs. A parent's equation cannot read a hidden variable by path.
  const active=new Set<string>();
  function read(key:string):Form{
    const known=env.get(key);
    if(known)return known;
    if(active.has(key)||active.size>256)fail("Split the algebraic dependency at "+key+".");
    active.add(key);
    if(a.variables.get(key)?.owner!==s.path&&!targets.has(key))fail("Expose "+key+" through a public output.");
    const v=c.constants.get(key);
    const ast=c.equations.get(key);
    if(c.tables.has(key)||c.uniflows.has(key)||(!ast&&v===undefined))
      fail("Use a static, unclipped affine signal at "+key+".");
    if(ast)for(const input of references(ast))read(input);
    const p=v!==undefined?constant(decimal(v)):checked(expression(ast!,env,w,key),key);
    env.set(key,p);
    active.delete(key);
    return p;
  }
  const visible:Forms=new Map(top.outputs.map(p=>[p.id,read(p.path)]));
  const unplaced=children.map(({id,model})=>({id,model,
    feeds:new Map(model.inputs.map(p=>[p.id,read(p.path)])) as Forms}));
  const branches:Branch[]=[];
  const expand=ports(top.inputs);
  while(unplaced.length){
    const next=unplaced.findIndex(b=>Array.from(b.feeds.values()).every(f=>places(f).every(k=>expand.has(k))));
    if(next<0)fail("Circular use of port guarantees in "+s.name+". Split the cycle or check a stateful model separately.");
    const [child]=unplaced.splice(next,1);
    const actual=replace(child.feeds,expand,w);
    branches.push({...child,actual});
    for(const [port,f] of child.model.actual)expand.set(join(child.id,port),substitute(f,actual,w));
  }
  return {...top,branches,visible,actual:replace(visible,expand,w)};
}

export function compileContracts(a:Assembly){
  const {compiled:c,blackBoxes,problems}=compile(a.root.graph);
  if(!c||blackBoxes.length)fail(problems.find(p=>p.severity==="error")?.message??"Open all components and check the equations.");
  if(c.delays.length)fail("Delayed inputs require a temporal check. Use an instantaneous port contract.");
  if(a.scopes.size>160)fail("Select a system with at most 160 occurrences for the port contract check.");
  const work=new Work();
  return {root:layer(a,c,a.root,work),work};
}
