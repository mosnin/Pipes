import {z} from "zod";
import {compile} from "@/domain/dynamics/compile";
import {control,type Assembly} from "../assemble";
import {address,fail,intervalSchema} from "../format";
import {unitOf} from "../evaluate";
import {decimal,zero,type Q} from "./fraction";
import {caps,constant,expression,sum,variable,vertices,Work,type Domain,type Poly} from "./polynomial";

export const format="fabric1.operating-limits.v1";
export const interval=intervalSchema;
export const specification=z.strictObject({
  stocks:z.array(interval).min(1).max(caps.variables),
  inputs:z.array(interval).max(caps.variables).default([]),
  outputs:z.array(interval).max(caps.variables).default([]),
  tune:interval.optional(),
  settings:z.record(address,z.number()).default({})
});
export type Limits=z.infer<typeof specification>;
export type Range=z.infer<typeof interval>;
export type Axis={path:string;name:string;unit:string;kind:"stock"|"input"|"setting"|"output";lo:Q;hi:Q;value?:Q};
export function readLimits(input:unknown){
  const result=specification.safeParse(input);
  if(!result.success)return fail("Check the operating limits. "+result.error.issues.slice(0,3).map(r=>r.path.join(".")+" "+r.message).join(" / "));
  return result.data;
}

export function compileLimits(a:Assembly,input:unknown){
  return compileFamily(a,readLimits(input));
}
export function compileFamily(a:Assembly,spec:Limits,controls:Range[]=[]){
  control(a,spec.settings);
  const {compiled:c,problems,blackBoxes}=compile(a.root.graph);
  if(!c)fail(problems.find(p=>p.severity==="error")?.message??"Check the system equations.");
  if(blackBoxes.length)fail("Open all components to check their continuous operating limits.");
  if(c.delays.length)fail("Operating limits require explicit stocks. Replace hidden delays with explicit storage or use a simulation.");
  if(c.tables.size)fail("Table lookups require a separate bound. Use a multi-affine equation.");
  if((!c.stocks.length&&!controls.length)||c.stocks.length>caps.variables)
    fail(controls.length?"Use at most 128 stocks.":"Use between 1 and 128 stocks.");
  const box:Domain=new Map();
  const axes=new Map<string,Axis>();
  const stocks=new Set(c.stocks);
  const quantities=(items:Range[],kind:Axis["kind"])=>{
    for(const {path,lo,hi} of items){
      if(axes.has(path))fail("Give each quantity only one role. Repeated "+path+".");
      const v=a.variables.get(path)?.part;
      if(!v)fail("Unknown address "+path+".");
      const l=decimal(lo),h=decimal(hi);
      const axis:Axis={kind,path,name:v.name,unit:unitOf(a,path),lo:l,hi:h};
      axes.set(path,axis);
      if(kind==="stock"){
        if(!stocks.has(path))fail("Use the physical stock address at "+path+".");
        if(v.kind==="stock"&&v.nonNegative&&lo<0)fail("Use a nonnegative lower limit at "+path+".");
      }else if(kind==="output"){
        if(!c.equations.has(path))fail("An output must be a computed variable at "+path+".");
        continue;
      }else{
        if(!c.constants.has(path)||!a.controls.has(path))fail("Choose an independent constant at "+path+".");
        const y=spec.settings[path]??c.constants.get(path)!;
        if(y<lo||y>hi)fail("The setting for "+path+" lies outside the selected interval.");
        axis.value=decimal(y);
      }
      box.set(path,[l,h]);
    }
  };
  quantities(spec.stocks,"stock");
  quantities(spec.inputs,"input");
  if(spec.tune)quantities([spec.tune],"setting");
  quantities(controls,"setting");
  quantities(spec.outputs,"output");
  for(const path of stocks)if(!box.has(path))fail("Include the limits of "+path+".");
  const w=new Work();
  const expressions=new Map<string,Poly>();
  for(const [key,v] of c.constants)
    expressions.set(key,box.has(key)?variable(key):constant(decimal(spec.settings[key]??v)));
  const initial=new Map(expressions);
  for(const key of c.initialOrder)
    initial.set(key,expression(c.initials.get(key)!,initial,w,key+" initial value"));
  for(const path of stocks)expressions.set(path,variable(path));
  for(const path of c.order){
    let p=expression(c.equations.get(path)!,expressions,w,path);
    if(c.uniflows.has(path)){
      let positive=false,negative=false;
      vertices(p,box,undefined,w,({b})=>{positive||=b.n>0n;negative||=b.n<0n;});
      if(positive&&negative)fail("The clamp at "+path+" changes branch inside these limits. Split its range or use a simulation.");
      if(!positive)p=constant(zero);
    }
    expressions.set(path,p);
  }
  const rates=new Map<string,Poly>();
  for(const path of stocks){
    let p=constant(zero);
    for(const {flow} of c.inflows.get(path)??[])p=sum(p,expressions.get(flow)!,w);
    for(const flow of c.outflows.get(path)??[])p=sum(p,expressions.get(flow)!,w,true);
    rates.set(path,p);
  }
  return {spec,box,axes,rates,expressions,initial,w,knob:spec.tune?.path,
    x:spec.tune?axes.get(spec.tune.path)!.value!:zero,timeUnit:c.graph.time.unit,
    step:decimal(c.graph.time.dt),method:c.graph.method};
}
export type Model=ReturnType<typeof compileLimits>;
