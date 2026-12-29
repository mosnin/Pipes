/** An installation, port or connection is identified separately from
 * where it appears in a collection. Protect reorders as well as edits.
 * The result covers the full union. Filter deleted keys only after the
 * caller has chosen which conflicting additions and deletions to keep. */
export type Orders = [string[],string[],string[]];

const cmp = (a:string,b:string) => a<b?-1:a>b?1:0;
const positions = (keys:string[]) => new Map(keys.map((key,i)=>[key,i]));
function orientation(index:Map<string,number>,a:string,b:string){
  const i=index.get(a),j=index.get(b);
  return i===undefined||j===undefined?0:i<j?1:-1;
}

export function combinedOrder([base,left,right]:Orders):string[]|undefined{
  const keys=Array.from(new Set([...base,...left,...right])).sort(cmp);
  const [o,l,r]=[base,left,right].map(positions);
  const keeps=(list:string[])=>{
    let last=-1;
    for(const key of list){
      const i=o.get(key);
      if(i===undefined)continue;
      if(i<last)return false;
      last=i;
    }
    return true;
  };
  // In the common case of insertions or deletions the adjacent pairs
  // already imply all within-side comparisons.
  const simple=keeps(left)&&keeps(right);
  if(!simple&&keys.length>1024)return;
  const next=new Map<string,string[]>(),counts=new Map<string,number>();
  for(const k of keys){next.set(k,[]);counts.set(k,0);}
  function before(a:string,b:string){
    next.get(a)!.push(b);
    counts.set(b,counts.get(b)!+1);
  }
  if(simple){
    for(const list of [base,left,right]){
      for(let i=1;i<list.length;i++)before(list[i-1],list[i]);
    }
  }else{
    for(let i=0;i<keys.length;i++)for(let j=i+1;j<keys.length;j++){
      const a=keys[i],b=keys[j];
      const old=orientation(o,a,b),x=orientation(l,a,b),y=orientation(r,a,b);
      // One side can change a base relation. Two additions can disagree
      // where the base supplied no relation at all.
      if(!old&&x&&y&&x!==y)return;
      const sign=old?(x===-old||y===-old?-old:old):(x||y);
      if(sign===1)before(a,b);
      if(sign===-1)before(b,a);
    }
  }
  const ready=keys.filter(k=>!counts.get(k)).reverse(),order:string[]=[];
  while(ready.length){
    const k=ready.pop()!;
    order.push(k);
    for(const v of next.get(k)!){
      const d=counts.get(v)!-1;
      counts.set(v,d);
      if(!d){
        let lo=0,hi=ready.length;
        while(lo<hi){
          const mid=(lo+hi)>>>1;
          if(ready[mid]>v)lo=mid+1;else hi=mid;
        }
        ready.splice(lo,0,v);
      }
    }
  }
  return order.length===keys.length?order:undefined;
}

/** A deliberate override keeps the selected side's order. Only that
 * side can order its entries. Put other retained entries last by ID. */
export function preferredOrder(list:string[],keys:string[]){
  const seen=new Set(list);
  return [...list,...keys.filter(k=>!seen.has(k)).sort(cmp)];
}
