import type {Plane} from "./direction";

const dot=(a:number[],b:number[])=>a.reduce((s,x,i)=>s+x*b[i],0);
const norm=(a:number[])=>Math.sqrt(dot(a,a));

/** Orthogonalize a row twice. Only the small working set (at most 12
 * independent constraints) enters the triangular systems. */
function project(a:number[],q:number[][]){
  const coefficients=q.map(()=>0);
  const r=a.slice();
  for(let pass=0;pass<2;pass++)for(const [j,v] of q.entries()){
    const step=dot(r,v);
    coefficients[j]+=step;
    for(let i=0;i<r.length;i++)r[i]-=step*v[i];
  }
  return {r,coefficients};
}

/** An independent primal search for ill-scaled or nearly flat cases.
 * Keep a feasible step, one highest row and a working set of ties or
 * box walls. Subtract the pivot row so the cost becomes quadratic with
 * identity curvature on the active face. Stop on rank loss or cycling.
 * The caller always checks the interval, even at a stationary point. */
export function faces(rows:Plane[],low:number[],high:number[],mu:number,
  offer:(point:number[],weights:number[],pivots:number)=>boolean){
  const n=rows.length;
  const all=Array.from({length:n+2*low.length},(_,i)=>i);
  let pivot=rows.reduce((a,r,i)=>r.offset>rows[a].offset?i:a,0);
  const set=new Set([pivot]),seen=new Set<string>();
  let x=low.map(()=>0);
  for(let it=1;it<=96;it++){
    const key=[...set].sort((a,b)=>a-b).join();
    if(seen.has(key))return it-1;
    seen.add(key);
    const base=rows[pivot];
    function constraint(j:number){
      if(j<n)return {a:rows[j].normal.map((v,i)=>v-base.normal[i]),b:base.offset-rows[j].offset};
      const axis=(j-n)>>1,upper=(j-n)%2;
      return {a:low.map((_,i)=>i===axis?upper?1:-1:0),b:upper?high[axis]:-low[axis]};
    }
    const ids=Array.from(set).filter(j=>j!==pivot);
    const q:number[][]=[],matrix:number[][]=[],y:number[]=[];
    for(const j of ids){
      const {a,b}=constraint(j);
      const {r,coefficients}=project(a,q);
      const length=norm(r);
      if(!(length>1e-12*norm(a)))return it;
      y.push((b-dot(coefficients,y))/length);
      q.push(r.map(v=>v/length));
      matrix.push([...coefficients,length]);
    }
    // y gives the fixed coordinates in the row space. The optimum on the
    // free coordinates follows by projecting the negative gradient.
    const {r,coefficients}=project(base.normal,q);
    const target=x.map((_,i)=>q.reduce((s,u,j)=>s+u[i]*y[j],q.length===x.length?0:-r[i]/mu));
    if(!target.every(Number.isFinite))return it;
    let blocking=-1,alpha=1;
    for(const j of all){
      if(set.has(j))continue;
      const {a,b}=constraint(j);
      const next=dot(a,target)-b;
      if(!(next>1e-12*Math.max(1,Math.abs(b))))continue;
      const slack=Math.max(0,b-dot(a,x));
      const limit=slack/(slack+next);
      if(limit>=alpha||q.length===x.length||norm(project(a,q).r)<=1e-12*norm(a))continue;
      blocking=j;alpha=limit;
    }
    if(blocking>=0){
      x=x.map((v,i)=>v+(target[i]-v)*alpha);
      set.add(blocking);
      continue;
    }
    x=target;
    // Transpose solve for the multipliers. Wall multipliers need not
    // enter the dual bound, since its minimum already respects the box.
    const multipliers=y.map((v,i)=>-mu*v-coefficients[i]);
    const weights=rows.map(()=>0);
    let remainder=1,least=-1e-13,drop=-1;
    for(let i=ids.length-1;i>=0;i--){
      const lambda=multipliers[i]/matrix[i][i];
      if(!Number.isFinite(lambda))return it;
      for(let j=0;j<i;j++)multipliers[j]-=lambda*matrix[i][j];
      const id=ids[i];
      if(id<n){weights[id]=lambda;remainder-=lambda;}
      if(lambda<least){least=lambda;drop=id;}
    }
    weights[pivot]=remainder;
    if(remainder<least)drop=pivot;
    if(offer(target,weights,it)||drop<0)return it;
    set.delete(drop);
    if(drop===pivot)pivot=weights.reduce((a,v,j)=>v>weights[a]?j:a,0);
  }
  return 96;
}
