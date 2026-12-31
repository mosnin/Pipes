import type {Compiled} from "@/domain/dynamics/compile";
import {fail} from "../format";
import {expression,lookup,type Frame} from "./expression";
import type {Tape} from "./tape";

type Tap=(pipe:number)=>number;

/** Reconstruct the exact finite step in the forward solver, including
 * the left endpoint of the input interval and the RK4 closing stage.
 * Transport inputs come from the history of accepted steps. */
export function program(t:Tape,c:Compiled,dt:number,sampled=false){
  const {graph}=c;
  const {start}=graph.time;
  const variables=[...c.constants.keys(),...c.stocks,...c.order];
  const index=new Map(variables.map((id,i)=>[id,i]));
  const address=(path:string)=>index.get(path)??fail("Missing a numerical coordinate for "+path+".");
  const nodeIndex=new Map(graph.nodes.map((node,i)=>[node.id,i]));
  const stockIndex=new Map(c.stocks.map((id,i)=>[id,i]));
  const constants=[...c.constants.entries()];
  let size=c.stocks.length,pipeCount=0;
  const delays=c.delays.map((d,j)=>{
    const stages=d.order==="pipeline"?(d.kind==="material"?1:0):d.order;
    const offset=size;
    size+=stages;
    return {...d,offset,stages,pipe:d.order==="pipeline"?pipeCount++:-1,
      source:address(d.from),index:variables.length+j};
  });
  const delayByEdge=new Map(delays.map(d=>[d.edgeId,d]));
  const pipes=delays.filter(d=>d.pipe>=0);
  function read(id:string,edge?:string,kind:"material"|"information"="information"){
    const d=edge?delayByEdge.get(edge):undefined;
    return d?.kind===kind?d.index:address(id);
  }
  const init=c.initialOrder.map(id=>({i:stockIndex.get(id)!,node:nodeIndex.get(id)!,
    run:expression(t,c.initials.get(id)!,address)}));
  const terms=c.order.map(id=>({
    i:address(id),node:nodeIndex.get(id)!,table:c.tables.get(id),positive:c.uniflows.has(id),
    run:expression(t,c.equations.get(id)!,name=>read(name,c.reads.get(id)?.get(name)))
  }));
  const stocks=c.stocks.map(id=>({
    incoming:(c.inflows.get(id)??[]).map(x=>read(x.flow,x.edgeId,"material")),
    outgoing:(c.outflows.get(id)??[]).map(address)
  }));
  function frame(slots:number[],time:number,k:number):Frame{
    return {slots,time,step:k,dt,seed:graph.seed,node:0,draw:0,
      trigger:sampled&&k>=0?start+k*dt:undefined};
  }
  const parameters=()=>constants.map(([,value])=>t.input(value));

  function observe(params:number[],x:number[],time:number,k:number,tap:Tap){
    const slots=params.slice();
    for(let i=0;i<stocks.length;i++)slots.push(x[i]);
    for(const d of delays){
      if(d.pipe>=0)slots[d.index]=tap(d.pipe);
      else {
        const last=x[d.offset+d.stages-1];
        slots[d.index]=d.kind==="material"?t.divide(last,d.time/d.stages):last;
      }
    }
    const env=frame(slots,time,k);
    for(const term of terms){
      env.node=term.node;
      env.draw=0;
      let value=term.run(env);
      if(term.table)value=lookup(t,term.table,value);
      slots[term.i]=term.positive?t.positive(value):value;
    }
    return slots;
  }

  function initial(params:number[]){
    const x=Array<number>(size).fill(0),history=Array<number>(pipeCount).fill(0);
    const env=frame(params.slice(),start,-1);
    for(const op of init){
      env.node=op.node;
      env.draw=0;
      x[op.i]=env.slots[constants.length+op.i]=op.run(env);
    }
    let passes=0,moved=0;
    const prior=new Float64Array(delays.length);
    for(let pass=0;pass<40&&delays.length;pass++){
      const slots=observe(params,x,start,0,i=>history[i]);
      moved=0;
      for(const [i,d] of delays.entries()){
        const input=slots[d.source],value=t.v[input];
        if(!Number.isFinite(value))continue;
        moved=Math.max(moved,Math.abs(prior[i]-value));
        prior[i]=value;
        if(d.pipe>=0){
          history[d.pipe]=input;
          if(d.kind==="material")x[d.offset]=t.scale(input,d.time);
        }else{
          const amount=d.kind==="material"?t.divide(t.scale(input,d.time),d.stages):input;
          for(let j=0;j<d.stages;j++)x[d.offset+j]=amount;
        }
      }
      passes=pass+1;
      if(pass>0&&moved<1e-12)break;
    }
    return {x,history,passes,moved};
  }

  function slope(x:number[],slots:number[]){
    const result=stocks.map(s=>{
      let delta=0;
      for(const i of s.incoming)delta=t.plus(delta,slots[i]);
      for(const i of s.outgoing)delta=t.minus(delta,slots[i]);
      return delta;
    });
    for(const d of delays){
      const input=slots[d.source];
      if(d.pipe>=0){
        if(d.kind==="material")result[d.offset]=t.minus(input,slots[d.index]);
        continue;
      }
      const tau=d.time/d.stages;
      for(let j=0;j<d.stages;j++){
        const i=d.offset+j,before=j?x[i-1]:input;
        result[i]=d.kind==="material"?
          t.minus(j?t.divide(before,tau):input,t.divide(x[i],tau)):
          t.divide(t.minus(before,x[i]),tau);
      }
    }
    return result;
  }

  function interval(params:number[],x:number[],k:number,opening:number[],tap:(pipe:number,time:number)=>number){
    const time=start+k*dt;
    const at=(d:number[],h:number)=>x.map((xi,i)=>t.plus(xi,t.scale(d[i],h)));
    const advance=(d:number[],h:number)=>{
      const y=at(d,h);
      return slope(y,observe(params,y,time+h,k,i=>tap(i,time+h)));
    };
    const a=slope(x,opening);
    if(graph.method==="euler")return at(a,dt);
    const b=advance(a,dt/2),g=advance(b,dt/2),h=advance(g,dt);
    return x.map((xi,i)=>{
      const weighted=t.plus(t.plus(t.plus(a[i],t.scale(b[i],2)),t.scale(g[i],2)),h[i]);
      return t.plus(xi,t.scale(weighted,dt/6));
    });
  }
  return {constants,variables,delays,pipes,address,parameters,initial,observe,interval,size};
}
