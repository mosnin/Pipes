import {fail} from "../format";

export type Caution="tie"|"corner"|"gate"|"domain"|"table"|"timing"|"discrete"|"settling";
export const limits={local:200_000,operations:8_000_000,history:2_000_000,bins:32};

/** A scalar tape for one discrete step. Slot zero is a literal zero.
 * Keeping one tape and replaying accepted states avoids retaining a graph
 * of every arithmetic operation over the whole simulation. */
export class Tape {
  readonly v:number[]=[0];
  readonly adj:number[]=[0];
  private a:number[]=[0];
  private b:number[]=[0];
  private left:number[]=[0];
  private right:number[]=[0];
  private varies:boolean[]=[false];
  private flagged=new Map<number,Caution>();
  private last=0;
  operations=0;
  maxLocal=0;
  clear(){
    this.last=0;
    this.flagged.clear();
  }
  private slot(value:number,active:boolean,x=0,dx=0,y=0,dy=0){
    const i=++this.last;
    if(i>limits.local||++this.operations>limits.operations)
      fail("The sensitivity calculation exceeds its arithmetic budget. Use a shorter run or a smaller system.");
    if(i>this.maxLocal)this.maxLocal=i;
    this.v[i]=value;
    this.adj[i]=0;
    this.a[i]=x;
    this.b[i]=y;
    this.left[i]=dx;
    this.right[i]=dy;
    this.varies[i]=active;
    return i;
  }
  active(i:number){return this.varies[i];}
  literal(x:number){return this.slot(x,false);}
  input(x:number){return this.slot(x,true);}
  link(value:number,x:number,dx:number,y=0,dy=0){
    return this.slot(value,this.varies[x]||this.varies[y],x,dx,y,dy);
  }
  // Mark a particular use of a scalar. Reusing its source elsewhere
  // must not turn an unrelated branch into a warning.
  mark(slot:number,kind:Caution){
    const result=this.slot(this.v[slot],true,slot,1);
    this.flagged.set(result,kind);
    return result;
  }
  plus(x:number,y:number){return this.link(this.v[x]+this.v[y],x,1,y,1);}
  minus(x:number,y:number){return this.link(this.v[x]-this.v[y],x,1,y,-1);}
  times(x:number,y:number){return this.link(this.v[x]*this.v[y],x,this.v[y],y,this.v[x]);}
  scale(x:number,factor:number){return this.link(this.v[x]*factor,x,factor);}
  quotient(x:number,y:number){
    const result=this.v[x]/this.v[y];
    return this.link(result,x,1/this.v[y],y,-result/this.v[y]);
  }
  divide(x:number,denominator:number){return this.link(this.v[x]/denominator,x,1/denominator);}
  positive(x:number){
    const a=this.v[x];
    if(a===0&&this.active(x))return this.mark(0,"corner");
    return this.link(Math.max(0,a),x,a>0?1:0);
  }
  seed(slot:number,weight:number){
    if(!this.varies[slot]||weight===0)return;
    const next=this.adj[slot]+weight;
    if(!Number.isFinite(next))fail("The local slope is not finite. Check the parameters and operating point.");
    this.adj[slot]=next;
  }
  reverse(caution:(kind:Caution)=>void){
    for(let i=this.last;i>0;i--){
      const d=this.adj[i];
      if(!d)continue;
      const note=this.flagged.get(i);
      if(note)caution(note);
      if(this.a[i])this.seed(this.a[i],d*this.left[i]);
      if(this.b[i])this.seed(this.b[i],d*this.right[i]);
    }
  }
}
