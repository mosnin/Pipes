import type {Ast} from "@/domain/dynamics/expr";
import {fail} from "../format";
import {decimal,one,zero,type Q} from "./fraction";

// A single symbol per physical address preserves equalities across ports.
// Identically zero coefficients disappear before selecting a face's dimensions.
export type Poly=Map<string,Q>;
export type Domain=Map<string,readonly [Q,Q]>;
export type Point=Map<string,Q>;
export const caps={variables:128,terms:512,degree:24,work:1_600_000,corners:131_072};
export class Work{
  used=0; corners=0;
  add(n:number){
    if((this.used+=n)>caps.work)fail("Operating limit analysis exceeded the work budget. Split the system at a smaller boundary.");
  }
}
export const constant=(q:Q):Poly=>q.n?new Map([["",q]]):new Map();
export const variable=(key:string):Poly=>new Map([[key,one]]);
const keys=(key:string)=>key?key.split("*"):[];
function set(p:Poly,key:string,c:Q) {
  if(!c.n)return;
  const value=(p.get(key)??zero).plus(c);
  if(value.n)p.set(key,value);else p.delete(key);
  if(p.size>caps.terms)fail("Use at most 512 terms per equation after resolving ports.");
}
export function sum(a:Poly,b:Poly,w:Work,minus=false){
  w.add(a.size+b.size);
  const out=new Map(a);
  for(const [key,c] of b)set(out,key,minus?c.neg():c);
  return out;
}
export function scale(p:Poly,k:Q,w:Work){
  w.add(p.size);
  const out:Poly=new Map();
  for(const [key,v] of p)set(out,key,v.times(k));
  return out;
}
export function multiply(a:Poly,b:Poly,w:Work,path:string){
  w.add(a.size*b.size);
  const out:Poly=new Map();
  for(const [i,c] of a)for(const [j,v] of b){
    const vars=[...keys(i),...keys(j)].sort();
    w.add(vars.length);
    if(vars.length>caps.degree)fail("Reduce the number of factors at "+path+".");
    for(let k=1;k<vars.length;k++)if(vars[k]===vars[k-1])
      fail(path+" multiplies "+vars[k]+" by itself. Use each changing quantity at most once per product.");
    set(out,vars.join("*"),c.times(v));
  }
  return out;
}
export function expression(ast:Ast,env:Map<string,Poly>,w:Work,path:string):Poly{
  const run=(t:Ast):Poly=>{
    w.add(1);
    if(t.t==="num")return constant(decimal(t.v));
    if(t.t==="var")return env.get(t.name)??fail("Unresolved or time-varying term "+t.name+" at "+path+". Declare external inputs as bounded constants.");
    if(t.t==="neg")return scale(run(t.a),one.neg(),w);
    if(t.t==="bin"){
      const x=run(t.a),y=run(t.b);
      switch(t.op){
        case "+":return sum(x,y,w);
        case "-":return sum(x,y,w,true);
        case "*":return multiply(x,y,w,path);
        case "/":{
          if(!y.size)fail("Division by zero at "+path+".");
          if(y.size!==1||!y.has(""))fail("Use a fixed nonzero divisor at "+path+".");
          return scale(x,one.over(y.get("")!),w);
        }
      }
    }
    return fail("Use sums, differences, products of distinct inputs and division by fixed constants at "+path+".");
  };
  return run(ast);
}
export function symbols(p:Poly){
  return [...new Set([...p.keys()].flatMap(keys))].sort();
}
// Specialize one symbol. Group like terms again since a boundary value
// can remove a coupling entirely.
export function at(p:Poly,path:string,v:Q,w:Work){
  const out:Poly=new Map();
  w.add(p.size);
  for(const [key,c] of p){
    const ids=keys(key),i=ids.indexOf(path);
    if(i<0)set(out,key,c);
    else {ids.splice(i,1);set(out,ids.join("*"),c.times(v));}
  }
  return out;
}
export type Line={b:Q;m:Q};
export const value=(line:Line,x:Q)=>line.b.plus(line.m.times(x));
export function vertices(p:Poly,box:Domain,knob:string|undefined,w:Work,visit:(line:Line,point:Point)=>void){
  const ids=symbols(p).filter(k=>k!==knob);
  const steps=2**ids.length;
  if((w.corners+=steps)>caps.corners)fail("Too many local corners. Narrow the changing inputs or split large equations.");
  const items=[...p].map(([k,c])=>{
    const vars=keys(k);
    return {c,linear:knob!==undefined&&vars.includes(knob),ids:vars.filter(id=>id!==knob)};
  });
  w.add(steps*(ids.length+1+items.reduce((n,row)=>n+row.ids.length+1,0)));
  const intervals=ids.map(id=>box.get(id)??fail("Supply limits for "+id+"."));
  for(let i=0;i<steps;i++){
    const point:Point=new Map(ids.map((id,j)=>[id,intervals[j][(i>>j)&1]]));
    const line={b:zero,m:zero};
    for(const row of items){
      let q=row.c;
      for(const id of row.ids){q=q.times(point.get(id)!);if(!q.n)break;}
      if(row.linear)line.m=line.m.plus(q);else line.b=line.b.plus(q);
    }
    visit(line,point);
  }
}
