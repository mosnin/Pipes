import {reservationEngine,type Demand} from "../capacity";
import {BOUNDS,fail,MAX_QUANTITY} from "../format";

export type Row = readonly [parent:number, own:number|null, exclusive:0|1];
export type Layout = {rows:Row[];children:number[][];gaps:number[];limit:number};
export type Ceiling = {amount:number;peak:number;fits:boolean};
export type Witness = Ceiling & {active:number[];held:number[];local:number[]};
const allowed=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_QUANTITY;

/** Flatten exactly one installed tree. A missing *declaration* differs
 * from an explicit zero, even if the two have the same lower bound. */
export function layout(pool:Demand):Layout{
  const positions=new Map<string,number>();
  const gaps:number[]=[],rows:Row[]=[],children=pool.shares.map(()=>[] as number[]);
  if(!allowed(pool.limit)||!children.length||children.length>BOUNDS.parts+1)fail("Use a bounded installation.");
  for(const [i,x] of pool.shares.entries()){
    const parent=x.path.includes(".")?x.path.slice(0,x.path.lastIndexOf(".")):"";
    const owner=i?positions.get(parent):-1;
    if(owner===undefined||positions.has(x.path)||!i&&x.path!==""||!allowed(x.own))
      fail("Check each reservation and its parent.");
    if(!x.declared){
      if(x.own||x.mode!=="concurrent")fail("A missing amount must keep concurrent children.");
      gaps.push(i);
    }
    if(i)children[owner].push(i);
    positions.set(x.path,i);
    rows.push([owner,x.declared?x.own:null,x.mode==="exclusive"?1:0]);
  }
  return {rows,children,gaps,limit:pool.limit};
}

/** A separate, unbounded calculation keeps the amount of a shortfall.
 * Peak totals at the installation size limit are exact safe integers.
 * Cross-check every subtree against the bounded combiner. */
export function witness(tree:Layout,amount:number,selected?:ReadonlySet<number>):Witness{
  if(!allowed(amount))fail("Use a whole nonnegative reservation up to "+MAX_QUANTITY+".");
  const {rows,children,limit}=tree,{combine}=reservationEngine();
  const local=rows.map((x,i)=>x[1]??(selected&&!selected.has(i)?0:amount));
  const held=local.slice(),bounded=local.slice();
  const choice=new Int32Array(rows.length).fill(-1);
  for(let i=rows.length-1;i>=0;i--){
    const mode=rows[i][2];
    let subtotal=0,charged=0;
    for(const j of children[i]){
      if(mode===0)subtotal+=held[j];
      else if(choice[i]<0||held[j]>subtotal){choice[i]=j;subtotal=held[j];}
      charged=combine(limit,charged,bounded[j],mode);
    }
    held[i]+=subtotal;
    bounded[i]=combine(limit,combine(limit,0,local[i],0),charged,0);
    if(bounded[i]!== (held[i]>limit?-1:held[i]))fail("The capacity calculations disagree.");
  }
  // The first maximizing child is sufficient for a witness. Other
  // children can tie. The peak-contributors view retains all those ties.
  const active=[0];
  let sum=0;
  for(let p=0;p<active.length;p++){
    const i=active[p];
    sum+=local[i];
    if(choice[i]>=0)active.push(choice[i]);
    else active.push(...children[i]);
  }
  if(sum!==held[0])fail("The selected path does not explain the declared demand.");
  return {amount,peak:held[0],fits:held[0]<=limit,active,local,held};
}
