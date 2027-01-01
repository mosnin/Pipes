import {fail,MAX_QUANTITY} from "../format";
import {witness,type Layout} from "./layout";

// best[k] is the largest DECLARED load on a feasible schedule that can
// also include k charged gaps. The k extra amounts are not counted yet.
// No unavailable buckets: a feasible k also permits 0..k-1. The curve
// is nonincreasing but need not be concave across an exclusive choice.
type Curve={
  best:number[];
  recover:(k:number,out:number[])=>void;
};
function together(a:Curve,b:Curve,exclusive:boolean):Curve{
  const x=a.best,y=b.best;
  if(exclusive){
    const best=Array.from({length:Math.max(x.length,y.length)},(_,i)=>Math.max(x[i]??-1,y[i]??-1));
    return {best,recover(k,out){if(k)(best[k]===x[k]?a:b).recover(k,out);}};
  }
  const best:number[]=Array(x.length+y.length-1).fill(-1);
  const split=new Uint16Array(best.length);
  // A tied partition favors earlier installations. The representation
  // keeps a single backpointer per total, not every optimal charge set.
  for(let i=x.length-1;i>=0;i--)for(let j=0;j<y.length;j++){
    const k=i+j,v=x[i]+y[j];
    if(v>best[k]){best[k]=v;split[k]=i;}
  }
  return {best,recover(k,out){
    if(k){a.recover(split[k],out);b.recover(k-split[k],out);}
  }};
}

function profile(tree:Layout){
  function group(lo:number,hi:number,list:number[],exclusive:boolean):Curve{
    if(hi-lo===1)return visit(list[lo]);
    const mid=(lo+hi)>>>1;
    return together(group(lo,mid,list,exclusive),group(mid,hi,list,exclusive),exclusive);
  }
  function visit(i:number):Curve{
    const [,local,mode]=tree.rows[i];
    const own:Curve={best:local===null?[0,0]:[local],recover(k,out){if(k)out.push(i);}};
    const children=tree.children[i];
    return children.length?together(own,group(0,children.length,children,mode===1),false):own;
  }
  const root=visit(0);
  const frontier:{count:number;amount:number;known:number}[]=[];
  let previous=MAX_QUANTITY+1;
  for(const [k,known] of root.best.entries()){
    // The best schedule with k simultaneous charges may exclude a more
    // expensive sibling. Scan every bucket, including after a decrease.
    const amount=known>tree.limit?0:k?Math.floor((tree.limit-known)/k)+1:MAX_QUANTITY+1;
    if(amount<previous){
      frontier.push({count:k,amount,known});
      previous=amount;
    }
  }
  return {root,frontier};
}

export function pressure(tree:Layout,amount:number){
  const full=witness(tree,amount);
  const {root,frontier}=profile(tree);
  let count:number|null=null,peak=0,previous:number|null=null;
  for(const [k,known] of root.best.entries()){
    const value=known+k*amount;
    if(count===null&&value>tree.limit){count=k;previous=k?peak:null;}
    peak=Math.max(peak,value);
  }
  if(full.peak!==peak||count!==(frontier.find(f=>f.amount<=amount)?.count??null))
    fail("The pressure and reservation calculations disagree.");
  const selected:number[]=[];
  if(count!==null)root.recover(count,selected);
  const charged=new Set(selected);
  const trace=count===null?full:witness(tree,amount,charged);
  if(count!==null){
    const active=new Set(trace.active);
    if(charged.size!==count||trace.fits||trace.peak!==root.best[count]+count*amount||
        selected.some(i=>tree.rows[i][1]!==null||!active.has(i))||previous!==null&&previous>tree.limit)
      fail("Cannot reproduce the minimum overrun.");
  }
  return {amount,peak,simultaneous:root.best.length-1,frontier,count,previous,selected,trace};
}
export type Pressure=ReturnType<typeof pressure>;
