import {fail} from "../format";
import type {Branch} from "./plan";

/**
 * A disjoint sum represents a choice. A product pairs independent blocks.
 * Record the actual compatible pairs as the shared-state fold runs. A local
 * case can be reused by many sums, so count its contexts in reverse order.
 * A context omits one subtree. Its first ID has zeroes at precisely those
 * mixed-radix positions, so a descendant contributes by ordinary addition.
 */
type Cell={n:bigint;first:bigint};
type Step=Cell&{left:number;right:number;product:boolean};
type Input={node:number;paths:string[];cases:number[]};
export type Link={tape:Tape;node:number};
type Tagged={n:bigint;first?:bigint;link?:Link};
export type Source={path:string;load:number;outcome:string;n:bigint;first:bigint};

export class Tape {
  private readonly steps:Step[]=[];
  private readonly inputs:Input[]=[];
  private readonly strides=new Map<Branch,bigint>();
  private readonly width:bigint;

  constructor(root:Branch){
    this.width=root.total;
    let stride=1n;
    const place=(b:Branch)=>{
      if(b.children.length){
        for(let i=b.children.length-1;i>=0;i--)place(b.children[i]);
      }else{
        this.strides.set(b,stride);
        stride*=b.total;
      }
    };
    place(root);
    if(stride!==root.total)fail("Check the load positions before tracing.");
  }

  private append(entry:Step):Link{
    if(this.steps.length>=200000)fail("Too many operations to trace. Narrow the study with readings or conditions.");
    const node=this.steps.push(entry)-1;
    return {tape:this,node};
  }

  input(b:Branch,cases:number[],id:bigint){
    const stride=this.strides.get(b);
    if(!stride||id<0n||id>=b.total||!b.paths||cases.length!==b.paths.length)fail("Inconsistent trace input.");
    const link=this.append({n:1n,first:id*stride,left:-1,right:-1,product:false});
    this.inputs.push({node:link.node,paths:b.paths,cases});
    return link;
  }

  combine(a:Link,b:Link,product:boolean,n:bigint){
    if(a.tape!==this||b.tape!==this)fail("Use one combination trace at a time.");
    const x=this.steps[a.node].first,y=this.steps[b.node].first;
    const first=product?x+y:x<y?x:y;
    return this.append({left:a.node,right:b.node,n,first,product});
  }

  /** Select a fitting start that the proposed sensors cannot distinguish
   * from the target. Minimize the number of differing signals. Multiplication
   * joins disjoint installation paths, so both distance and ID add exactly. */
  oracle(roots:Tagged[],annotate:(paths:string[],cases:number[])=>bigint|undefined){
    type Option={mask:bigint;id:bigint;size:number};
    function least(a:Option|undefined,b:Option|undefined){
      if(!a)return b;
      if(!b)return a;
      if(a.size!==b.size)return a.size<b.size?a:b;
      return a.id<=b.id?a:b;
    }
    const entries=this.steps;
    const seeds=roots.flatMap(r=>{
      if(!r.n)return [];
      if(r.link?.tape!==this)fail("Mixed study traces.");
      return [r.link.node];
    });
    const active=new Uint8Array(entries.length);
    for(const i of seeds)active[i]=1;
    const order:number[]=[];
    for(let i=entries.length-1;i>=0;i--){
      if(!active[i])continue;
      const {left,right}=entries[i];
      if(left>=0){
        active[left]=active[right]=1;
        order.push(i);
      }
    }
    const leaves=this.inputs.flatMap(({node,paths,cases})=>{
      if(!active[node])return [];
      const mask=annotate(paths,cases);
      if(mask===undefined)return [];
      let size=0;
      for(let bits=mask;bits;bits&=bits-1n)size++;
      return [{node,entry:{mask,id:entries[node].first,size}}];
    });
    const values:(Option|undefined)[]=new Array(entries.length);
    return {
      work:order.length+leaves.length+seeds.length,
      // A compact topological circuit for independent checking. Channel IDs
      // describe disjoint closed intervals against this particular target.
      // Skip the optional certificate on larger graphs without changing search.
      circuit(){
        if(order.length+leaves.length+seeds.length>4096||!seeds.length)return;
        const nodes:number[][]=[];
        const keys=new Map<string,number>();
        const position=new Map<number,number>();
        let length=0;
        function add(row:number[]){
          const key=row.join(",");
          const prior=keys.get(key);
          if(prior!==undefined)return prior;
          const value=nodes.length;
          nodes.push(row);
          length+=row.length;
          keys.set(key,value);
          return value;
        }
        function at(node:number){
          const id=position.get(node);
          if(id===undefined)fail("Missing a passing case in the certificate.");
          return id;
        }
        for(const {node,entry} of leaves){
          const row=[0];
          for(let i=0,bits=entry.mask;bits;i++,bits>>=1n)if(bits&1n)row.push(i);
          position.set(node,add(row));
          if(length>6400)return;
        }
        for(let j=order.length-1;j>=0;j--){
          const node=order[j],s=entries[node];
          position.set(node,add([s.product?2:1,at(s.left),at(s.right)]));
        }
        let ids=seeds.map(at);
        while(ids.length>1){
          const next:number[]=[];
          for(let j=0;j<ids.length;j+=2)next.push(j+1===ids.length?ids[j]:add([1,ids[j],ids[j+1]]));
          ids=next;
        }
        if(nodes.length>768||length>6400)return;
        return {nodes,root:ids[0]};
      },
      find(exclude:bigint){
        for(const {node,entry} of leaves)values[node]=(entry.mask&exclude)?undefined:entry;
        for(let j=order.length-1;j>=0;j--){
          const i=order[j],s=entries[i];
          const a=values[s.left],b=values[s.right];
          values[i]=!s.product?least(a,b):a&&b?
            {id:a.id+b.id,mask:a.mask|b.mask,size:a.size+b.size}:undefined;
        }
        let result:Option|undefined;
        for(const i of seeds)result=least(result,values[i]);
        return result;
      }
    };
  }

  /** Reverse accumulation over (population, earliest original ID).
   * For a sum, every alternative sees the parent context. For a product,
   * either factor can be paired with every start from its sibling. */
  trace(outcomes:Record<string,Tagged[]>,emit:(s:Source)=>void){
    let visits=0;
    for(const [outcome,roots] of Object.entries(outcomes)){
      const contexts:(Cell|undefined)[]=new Array(this.steps.length);
      function send(i:number,n:bigint,first:bigint){
        const old=contexts[i];
        if(old){
          old.n+=n;
          if(first<old.first)old.first=first;
        }else contexts[i]={n,first};
      }
      for(const r of roots)if(r.n){
        if(r.link?.tape!==this||this.steps[r.link.node].first!==r.first||
           this.steps[r.link.node].n!==r.n)fail("The trace differs from the full system.");
        send(r.link.node,1n,0n);
      }
      for(let i=this.steps.length-1;i>=0;i--){
        const outside=contexts[i];
        if(!outside)continue;
        visits++;
        const {left,right,product}=this.steps[i];
        if(left<0)continue;
        if(product){
          const a=this.steps[left],b=this.steps[right];
          send(left,outside.n*b.n,outside.first+b.first);
          send(right,outside.n*a.n,outside.first+a.first);
        }else{
          send(left,outside.n,outside.first);
          send(right,outside.n,outside.first);
        }
      }
      for(const {node,paths,cases} of this.inputs){
        const c=contexts[node];
        if(!c)continue;
        const first=c.first+this.steps[node].first;
        if(first>=this.width||c.n>this.width)fail("Invalid original index in the trace.");
        for(const [i,path] of paths.entries())emit({outcome,path,load:cases[i],n:c.n,first});
      }
    }
    return {inputs:this.inputs.length,steps:this.steps.length,visits};
  }
}

/** A missing tag on a nonempty operand is allowed only for the identity
 * inserted when a container begins accumulating resource claims. */
export function operation(a:Tagged,b:Tagged,product:boolean,n:bigint){
  if(a.link&&b.link)return a.link.tape.combine(a.link,b.link,product,n);
  const missing=a.link?b:a;
  if(!product||missing.n!==1n||missing.first!==0n)fail("Missing combination trace.");
  return a.link??b.link;
}
