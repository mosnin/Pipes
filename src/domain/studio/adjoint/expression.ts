import type {Ast} from "@/domain/dynamics/expr";
import {hashDraw,tableLookup} from "@/domain/dynamics/simulate";
import type {TablePoint} from "@/domain/dynamics/types";
import {fail} from "../format";
import type {Tape} from "./tape";

export type Frame={
  time:number;dt:number;trigger?:number;seed:number;node:number;step:number;
  slots:number[];draw:number;
};
type Term=(e:Frame)=>number;
const on=(n:number)=>n!==0&&!Number.isNaN(n);

/** Mirror the closed equation language including lazy branches and the
 * order of random draws. Replay checks the original solver independently. */
export function expression(t:Tape,ast:Ast,read:(name:string)=>number):Term{
  const v=t.v;
  const gate=(p:number,value:number)=>t.active(p)?t.mark(value,"gate"):value;
  const bool=(x:number,y:number,truth:boolean)=>{
    const r=t.literal(Number(truth));
    return t.active(x)||t.active(y)?t.mark(r,"gate"):r;
  };
  function lower(n:Ast):Term{
    if(n.t==="num")return ()=>t.literal(n.v);
    if(n.t==="var"){
      if(n.name==="time")return e=>t.literal(e.time);
      if(n.name==="dt")return e=>t.literal(e.dt);
      if(n.name==="pi")return ()=>t.literal(Math.PI);
      const index=read(n.name);
      return e=>e.slots[index];
    }
    if(n.t==="neg"){
      const a=lower(n.a);
      return e=>t.scale(a(e),-1);
    }
    if(n.t==="bin"){
      const a=lower(n.a),b=lower(n.b);
      return e=>{
        const x=a(e),y=b(e),p=v[x],q=v[y];
        switch(n.op){
          case "+":return t.plus(x,y);
          case "-":return t.minus(x,y);
          case "*":return t.times(x,y);
          case "/":return t.quotient(x,y);
          case "^":{
            const z=p**q;
            const dx=q===0?0:q*p**(q-1),dy=p===0&&q>0?0:z*Math.log(p);
            if((t.active(x)&&!Number.isFinite(dx))||(t.active(y)&&!Number.isFinite(dy)))
              return t.mark(t.literal(z),"domain");
            return t.link(z,x,dx,y,dy);
          }
          case "<":return bool(x,y,p<q);
          case "<=":return bool(x,y,p<=q);
          case ">":return bool(x,y,p>q);
          case ">=":return bool(x,y,p>=q);
          case "==":return bool(x,y,p===q);
          case "!=":return bool(x,y,p!==q);
        }
      };
    }
    const args=n.args.map(lower);
    const [a,b,c]=args;
    switch(n.fn){
      case "min":case "max":return e=>{
        let i=a(e);
        for(let j=1;j<args.length;j++){
          const y=args[j](e),x=v[i],z=v[y];
          const val=n.fn==="min"?Math.min(x,z):Math.max(x,z);
          const tied=x===z&&(t.active(i)||t.active(y));
          const use=Object.is(val,x)?i:y;
          i=t.link(val,use,1);
          if(tied)i=t.mark(i,"tie");
        }
        return i;
      };
      case "abs":return e=>{
        const x=a(e);
        return v[x]===0&&t.active(x)?t.mark(0,"corner"):t.link(Math.abs(v[x]),x,Math.sign(v[x]));
      };
      case "exp":return e=>{const x=a(e),y=Math.exp(v[x]);return t.link(y,x,y);};
      case "ln":return e=>{const x=a(e);return t.link(Math.log(v[x]),x,1/v[x]);};
      case "sqrt":return e=>{
        const x=a(e),y=Math.sqrt(v[x]);
        return !y&&t.active(x)?t.mark(t.literal(y),"domain"):t.link(y,x,.5/y);
      };
      case "sin":return e=>{const x=a(e);return t.link(Math.sin(v[x]),x,Math.cos(v[x]));};
      case "cos":return e=>{const x=a(e);return t.link(Math.cos(v[x]),x,-Math.sin(v[x]));};
      case "floor":return e=>{
        const x=a(e),y=t.literal(Math.floor(v[x]));
        return t.active(x)?t.mark(y,"discrete"):y;
      };
      case "if":return e=>{const x=a(e);return gate(x,on(v[x])?b(e):c(e));};
      case "not":return e=>{const x=a(e);return bool(x,0,!on(v[x]));};
      case "and":case "or":return e=>{
        const x=a(e),truth=on(v[x]);
        if(n.fn==="and"?!truth:truth)return bool(x,0,truth);
        const y=b(e);
        return bool(x,y,on(v[y]));
      };
      case "step":return e=>{
        const start=b(e),eps=e.trigger===undefined?1e-9:e.dt*1e-8;
        const y=(e.trigger??e.time)>=v[start]-eps?a(e):0;
        return t.active(start)?t.mark(y,"timing"):y;
      };
      case "pulse":return e=>{
        const start=a(e),width=b(e),time=e.trigger??e.time,eps=e.trigger===undefined?1e-9:e.dt*1e-8;
        const hit=time>=v[start]-eps&&time<v[start]+Math.max(v[width],e.dt)-eps;
        const y=t.literal(Number(hit));
        return t.active(start)||t.active(width)?t.mark(y,"timing"):y;
      };
      case "ramp":return e=>{
        const slope=a(e),start=b(e),end=c?c(e):t.literal(Infinity);
        const stop=Math.min(e.time,v[end]);
        const time=t.link(stop,end,e.time>v[end]?1:0);
        const delta=t.positive(t.minus(time,start));
        const y=t.times(slope,delta);
        return stop===e.time&&stop===v[end]&&t.active(end)?t.mark(y,"corner"):y;
      };
      case "random":return e=>{
        const x=a(e),y=b(e),u=hashDraw(e.seed,e.node,e.step,e.draw++);
        return t.link(v[x]+(v[y]-v[x])*u,x,1-u,y,u);
      };
      case "safediv":return e=>{
        const y=b(e);
        return v[y]===0?gate(y,c?c(e):0):t.quotient(a(e),y);
      };
      default:return fail("Unsupported sensitivity equation.");
    }
  }
  return lower(ast);
}

export function lookup(t:Tape,table:TablePoint[],x:number){
  const value=t.v[x],y=tableLookup(table,value);
  if(!t.active(x))return t.literal(y);
  const i=table.findIndex(([v])=>value<=v);
  if(i>=0&&value===table[i][0])return t.mark(t.literal(y),"table");
  if(i<=0)return t.literal(y);
  const [a,u]=table[i-1],[b,v]=table[i];
  return t.link(y,x,(v-u)/(b-a));
}
