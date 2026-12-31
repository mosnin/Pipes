import {fail} from "../format";
import {operation,type Link} from "./tape";

/** Multiplicity and lexicographically first original id of a set. Width is
 * the full radix even after a filter: witnesses still index the original page. */
export type Count={n:bigint;first?:bigint;link?:Link};
export type Bucket=Count&{values:number[]};
export type Table={
  width:bigint;all:Count;local:Count;unknown:Count;usable:Count;
  buckets:Map<string,Bucket>;
};
export type Budget={pairs:number;stored:number};
export const none=():Count=>({n:0n});
const unit=():Count=>({n:1n,first:0n});
export function plus(a:Count,b:Count):Count{
  if(a.first===undefined)return b.link?{n:b.n,first:b.first,link:b.link}:{n:b.n,first:b.first};
  if(b.first===undefined)return a.link?{n:a.n,first:a.first,link:a.link}:{n:a.n,first:a.first};
  const n=a.n+b.n;
  const out:Count={n,first:a.first<b.first?a.first:b.first};
  if(a.link||b.link)out.link=operation(a,b,false,n);
  return out;
}
function times(a:Count,b:Count,base:bigint):Count{
  if(a.first===undefined||b.first===undefined)return none();
  const out:Count={n:a.n*b.n,first:a.first*base+b.first};
  if(a.link||b.link)out.link=operation(a,b,true,out.n);
  return out;
}
export function empty(width:bigint):Table{
  return {width,all:none(),local:none(),unknown:none(),usable:none(),buckets:new Map()};
}
export function add(q:Table,values:number[],value:Count,budget:Budget){
  const key=values.join(",");
  const old=q.buckets.get(key);
  if(!old){
    if(q.buckets.size>=8192||++budget.stored>100000)
      fail("Too many distinct resource totals. Narrow the readings or use fewer independent pools.");
  }
  q.buckets.set(key,{values,...(old?plus(old,value):value)});
}

export function joinTables(parts:Table[],amount:number[],exclusive:boolean[],budget:Budget){
  let current=empty(1n);
  current.all=unit();
  current.usable=unit();
  add(current,amount.map(()=>0),unit(),budget);
  for(const [i,right] of parts.entries())
    current=joinPair(current,right,i===parts.length-1?amount:undefined,exclusive,budget);
  return current;
}

export function joinPair(current:Table,right:Table,amount:number[]|undefined,exclusive:boolean[],budget:Budget){
    const base=right.width;
    const out=empty(current.width*base);
    out.all=times(current.all,right.all,base);
    out.usable=times(current.usable,right.usable,base);
    // A failed evaluation outranks a known local miss. Count a combination
    // once even if several descendants fail together.
    out.unknown=plus(times(current.unknown,right.all,base),
      times(plus(current.usable,current.local),right.unknown,base));
    out.local=plus(times(current.local,plus(right.usable,right.local),base),
      times(current.usable,right.local,base));
    budget.pairs+=current.buckets.size*right.buckets.size;
    if(budget.pairs>1_500_000)fail("Combining these pool claims exceeds the work allowance. Narrow the readings.");
    for(const l of current.buckets.values())for(const r of right.buckets.values()){
      const values=l.values.map((v,j)=>
        (exclusive[j]?Math.max(v,r.values[j]):v+r.values[j])+(amount?.[j]??0));
      add(out,values,times(l,r,base),budget);
    }
    return out;
}

export function merge(target:Table,source:Table,budget:Budget){
  if(target.width!==source.width)fail("Mismatched combination widths.");
  for(const key of ["all","unknown","local","usable"] as const)target[key]=plus(target[key],source[key]);
  for(const row of source.buckets.values())add(target,row.values,row,budget);
}

export function count(t:Table,limits:number[]){
  let fits=none(),held=none();
  const maximum=limits.map(()=>0),single=limits.map(()=>0n),excess=limits.map(()=>0n);
  for(const b of t.buckets.values()){
    let last=-1,breaches=0;
    for(const [i,x] of b.values.entries()){
      maximum[i]=Math.max(maximum[i],x);
      if(x>limits[i]){
        last=i;
        ++breaches;
        excess[i]+=b.n;
      }
    }
    if(breaches===1)single[last]+=b.n;
    // The trace starts at the individual demand buckets, never at a
    // temporary reprice or at a subtotal for a child group.
    const item=b.link?{n:b.n,first:b.first}:b;
    if(breaches)held=plus(held,item);
    else fits=plus(fits,item);
  }
  if(fits.n+held.n!==t.usable.n||t.local.n+t.unknown.n+t.usable.n!==t.all.n)
    fail("Combination totals disagree.");
  return {fits,held,maximum,single,excess};
}

export const digits=(v:Count)=>({count:String(v.n),...(v.first===undefined?{}:{first:String(v.first)})});
