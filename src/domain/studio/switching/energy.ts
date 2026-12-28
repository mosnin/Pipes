import type {Matrix,Box} from "./interval";
import {diff,eye,fraction,make,neg,positive,product,sum,transpose} from "./interval";
import type {Model} from "./model";

export type Handoff={i:number;j:number;f:Matrix};
export type Energy={
  kind:"common"|"dwell";
  forms:Matrix[];
  base:Box[][];
  decrease:Box[][];
  switches:Box[][];
};
// The checker uses only outward-rounded endpoints. No tolerance and no
// eigenvalue approximation is allowed on the acceptance path.
export function checkEnergy(model:Model,forms:Matrix[],edges?:Handoff[]):Energy|undefined{
  const common=edges===undefined;
  if(forms.length!==(common?1:model.modes.length))return;
  const n=model.states.length;
  const base:Box[][]=[],decrease:Box[][]=[],switches:Box[][]=[];
  for(const p of forms){
    if(p.length!==n||p.some(row=>row.length!==n))return;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(p[i][j].lo!==p[i][j].hi||p[i][j].lo!==p[j][i].lo)return;
    const v=positive(p);
    if(!v)return;
    base.push(v);
  }
  for(const [i,{a}] of model.modes.entries()){
    const b=product(common?forms[0]:forms[i],a);
    const v=positive(sum(b,transpose(b)).map(r=>r.map(neg)));
    if(!v)return;
    decrease.push(v);
  }
  if(edges){
    if(edges.length!==model.transitions.length)return;
    for(const [k,{i,j,f}] of edges.entries()){
      if(i!==model.transitions[k].i||j!==model.transitions[k].j)return;
      const v=positive(diff(forms[i],product(transpose(f),product(forms[j],f))));
      if(!v)return;
      switches.push(v);
    }
  }
  return {kind:common?"common":"dwell",forms,base,decrease,switches};
}

export const identity=(m:Model)=>checkEnergy(m,[eye(m.states.length)]);
// 32 fractional bits leave ample headroom in the exact checker. Proposals
// are normalized together, so the edge inequalities are preserved.
export function proposeEnergy(m:Model,ps:number[][][],edges?:Handoff[]){
  const size=Math.max(...ps.flat(2).map(Math.abs));
  if(!(size>0)||!Number.isFinite(size))return;
  const rounded=ps.map(p=>make(p.length,(i,j)=>{
    const x=(p[i][j]+p[j][i])/(2*size);
    return fraction(BigInt(Math.round(x*2**32)),1n<<32n);
  }));
  return checkEnergy(m,rounded,edges);
}
