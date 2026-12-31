import {compile} from "@/domain/dynamics/compile";
import {control,type Assembly} from "../assemble";
import {fail} from "../format";
import {unitOf} from "../evaluate";
import {decimal,one,zero,type Q} from "../invariance/fraction";
import {constant,expression,scale,sum,variable,Work,type Poly} from "../invariance/polynomial";

export const stateLimit=96;
export type Coordinate={path:string;owner:string;name:string;unit:string;lag?:{type:"material"|"information";edge:string;stage:number;count:number}};
export type Family=ReturnType<typeof family>;

// Resolve port aliases before extracting coefficients. A finite information
// delay stores a value. A finite material delay stores an amount. Its output
// and every downstream transfer are rates, so include 1/tau exactly once.
export function family(a:Assembly,settings:Record<string,number>,knob?:string,w=new Work()){
  control(a,settings);
  const {compiled:c,problems,blackBoxes}=compile(a.root.graph);
  if(!c)fail(problems.find(p=>p.severity==="error")?.message??"Check the system equations.");
  if(blackBoxes.length)fail("Expose all equations before checking feedback stability.");
  if(c.tables.size)fail("Table lookups change the dynamics. Use Shock response to test specific disturbances.");
  if(knob&&(!a.controls.has(knob)||!c.constants.has(knob)))fail("Choose an independent setting at "+knob+".");
  const n=c.stocks.length+c.delays.reduce((s,d)=>s+(d.order==="pipeline"?0:d.order),0);
  if(c.delays.some(d=>d.order==="pipeline"))fail("A transport delay needs its full history. Use finite lag stages or Shock response.");
  if(!n||n>stateLimit)fail("Use 1–"+stateLimit+" stock and lag states for stability.");
  const env=new Map<string,Poly>(),rates=new Map<string,Poly>();
  const stockSet=new Set(c.stocks);
  const coordinates:Coordinate[]=c.stocks.map(path=>{
    const v=a.variables.get(path)??fail("Unknown stock "+path+".");
    return {path,name:v.part.name,unit:unitOf(a,path),owner:v.owner};
  });
  for(const [path,v] of c.constants)env.set(path,knob===path?variable(path):constant(decimal(settings[path]??v)));
  for(const path of c.stocks)env.set(path,variable(path));
  const wires=new Map(a.wires.map(t=>[t.id,t]));
  const delays=c.delays.map(d=>{
    const count=Number(d.order);
    const inv=decimal(count).over(decimal(d.time));
    const wire=wires.get(d.edgeId)??fail("Unknown lag edge "+d.edgeId+".");
    const label=wire.label||a.variables.get(d.from)?.part.name||d.from;
    const stages=Array.from({length:count},(_,i)=>{
      const path="lag/"+d.edgeId+"/"+(i+1);
      const name=label+" · "+(i+1)+"/"+count;
      coordinates.push({path,owner:wire.scope,name,unit:unitOf(a,d.kind==="material"?d.to:d.from),
        lag:{type:d.kind,edge:d.edgeId,stage:i+1,count}});
      return path;
    });
    const last=variable(stages[count-1]);
    return {...d,stages,inv,out:d.kind==="material"?scale(last,inv,w):last};
  });
  const delayed=new Map(delays.map(d=>[d.edgeId,d]));
  for(const path of c.order){
    const reads=c.reads.get(path)!;
    const local=new Map<string,Poly>();
    for(const [src,id] of reads){
      const lag=delayed.get(id);
      const p=lag?.kind==="information"?lag.out:env.get(src);
      if(p)local.set(src,p);
    }
    let f=expression(c.equations.get(path)!,local,w,path);
    if(c.uniflows.has(path)){
      if(f.size&&!f.has("")||f.size>1)fail("The clamp on "+path+" can change branch. Use signed affine flows or a disturbance test.");
      if((f.get("")??zero).n<0n)f=constant(zero);
    }
    env.set(path,f);
  }
  for(const path of c.stocks){
    let rate=constant(zero);
    for(const {flow,edgeId} of c.inflows.get(path)??[])rate=sum(rate,delayed.get(edgeId)?.out??env.get(flow)!,w);
    for(const flow of c.outflows.get(path)??[])rate=sum(rate,env.get(flow)!,w,true);
    rates.set(path,rate);
  }
  for(const lag of delays)for(const [i,path] of lag.stages.entries()){
    const incoming=i?variable(lag.stages[i-1]):env.get(lag.from)!;
    const take=i===0&&lag.kind==="material"?incoming:scale(incoming,lag.inv,w);
    rates.set(path,sum(take,scale(variable(path),lag.inv,w),w,true));
  }
  const parts=(path:string)=>{
    const rate=rates.get(path)!;
    for(const term of rate.keys()){
      const vars=term.split("*").filter(x=>x&&x!==knob);
      if(vars.length>1)fail("The rate at "+path+" contains "+term+". Stability requires affine state equations. Try Shock response for nonlinear dynamics.");
    }
    const base=coordinates.map(q=>rate.get(q.path)??zero);
    const slope=coordinates.map(q=>knob?rate.get([q.path,knob].sort().join("*"))??zero:zero);
    return {base,slope,b:rate.get("")??zero,t:knob?rate.get(knob)??zero:zero};
  };
  const terms=coordinates.map(c=>parts(c.path));
  const matrix=terms.map(t=>t.base),slope=terms.map(t=>t.slope);
  return {coordinates,matrix,slope,stockCount:stockSet.size,knob,unit:a.book.time.unit,
    value:knob?decimal(settings[knob]??c.constants.get(knob)!):zero,
    at(x:Q){
      const m=terms.map(q=>q.base.map((v,j)=>v.plus(x.times(q.slope[j]))));
      return {matrix:m,offset:terms.map(q=>q.b.plus(x.times(q.t)))};
    }};
}
