import { type Arena, type Choice } from "./arena";
import { type Bounds, Work, limits } from "./plant";

export type Partition={
  rank:Int32Array;loss:Int32Array;pick:Int32Array;
  rounds:number;work:number;
};

/** Solve the finite sure-winning game. The dispatcher chooses a command,
 * the environment chooses any concrete outcome consistent with the new
 * observation. A cleared obligation must return infinitely often.
 *
 * In one round, seed cleared nodes that can stay inside the remaining
 * game. Then take the least controllable attractor. A choice becomes
 * eligible only when its last possible successor has entered. Repeat
 * from the smaller game if an outside trap was discovered. */
export function solve(a:Arena,bounds:Bounds=limits):Partition {
  const n=a.nodes.length,m=a.size.choices;
  const budget=new Work(bounds.solveWork,"policy search");
  const rank=new Int32Array(n),loss=new Int32Array(n).fill(-1),pick=new Int32Array(n);
  const reverse:{from:number;k:number;edge:number}[][]=a.nodes.map(()=>[]);
  const required=new Int32Array(m);
  let edge=0;
  for(const [from,s] of a.nodes.entries()){
    if(s.reason)loss[from]=0;
    for(const [k,c] of s.choices.entries()){
      if(!c.branches.length)throw new Error("Missing outcome.");
      required[edge]=c.branches.length;
      for(const {to} of c.branches)reverse[to].push({from,k,edge});
      edge++;
    }
  }
  let rounds=0;
  for(;;){
    rounds++;
    budget.count(n+m);
    const remaining=required.slice(),queue:number[]=[];
    rank.fill(-1);pick.fill(-1);
    for(let i=0;i<n;i++){
      const s=a.nodes[i];
      if(loss[i]!==-1||s.pending.length)continue;
      for(const [k,c] of s.choices.entries()){
        budget.count(c.branches.length);
        if(c.branches.some(b=>loss[b.to]>=0))continue;
        rank[i]=0;pick[i]=k;
        queue.push(i);
        break;
      }
    }
    for(const to of queue){
      const list=reverse[to];
      budget.count(list.length);
      for(const {from,k,edge} of list){
        if(loss[from]>=0||rank[from]>=0||--remaining[edge]!==0)continue;
        rank[from]=rank[to]+1;pick[from]=k;
        queue.push(from);
      }
    }
    let removed=0;
    for(let i=0;i<n;i++)if(loss[i]<0&&rank[i]<0){
      loss[i]=rounds;
      removed++;
    }
    if(!removed)return {rank,loss,pick,rounds,work:budget.units};
  }
}

export function safeChoice(x:Partition,i:number,c:Choice) {
  return x.rank[i]>=0&&c.branches.length>0&&c.branches.every(b=>
    x.rank[b.to]>=0&&(x.rank[i]===0||x.rank[b.to]<x.rank[i]));
}
export function refutation(x:Partition,i:number,c:Choice,cleared:boolean){
  return c.branches.find(b=>x.loss[b.to]>=0&&
    (cleared?x.loss[b.to]<x.loss[i]:x.loss[b.to]<=x.loss[i]));
}

/** A separate local verification pass, independent of the attractor queue
 * and its tie breaking. Winning moves stay in the region and reduce the
 * return bound whenever something is owed. Every losing move has a reply
 * which stays lost. Each cleared round strictly decreases the loss index,
 * so a bad reply either reaches a fault or eventually avoids all clears. */
export function verifies(a:Arena,x:Partition) {
  const {rank,loss,pick}=x,n=a.nodes.length;
  if([rank,loss,pick].some(q=>q.length!==n))return false;
  for(const [i,s] of a.nodes.entries()){
    const cleared=!s.pending.length;
    if(rank[i]>=0){
      if(s.reason||rank[i]>=n||loss[i]!==-1||cleared!==(rank[i]===0))return false;
      const c=s.choices[pick[i]];
      if(!c||!safeChoice(x,i,c))return false;
    }else{
      if(rank[i]!==-1||pick[i]!==-1||loss[i]<0||loss[i]>n)return false;
      if(!!s.reason!==(loss[i]===0))return false;
      if(s.reason?s.choices.length:!s.choices.length)return false;
      for(const c of s.choices)if(!refutation(x,i,c,cleared))return false;
    }
  }
  return true;
}
