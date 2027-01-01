import {type Assembly} from "../assemble";
import {fail,ModelError,type Propagation} from "../format";
import {family} from "../stability/model";
import {decimal,Q,one,zero} from "../invariance/fraction";
import {compare,dot,equal,product,same,type Response,type Matrix} from "./matrix";
import type {Envelopes} from "./limits";

export type Design=Propagation["options"][number];
export type Proposal=Design&{
  reason?:string;from?:number;row?:number;step?:Q;required?:Q;value?:number;actual?:Q;
  end?:Q[];binding?:number[];forecast?:Q[];reduction?:Q[];relief?:Q;loop?:Q
};

function choose(start:Q,to:Q,t:Q,endpoint:number){
  const diff=to.minus(start);
  const required=start.plus(t.times(diff));
  const candidates=[required.approx()];
  for(const base of [1_000_000_000_000n,1_000_000n]){
    const up=(t.n*base+t.d-1n)/t.d;
    candidates.push(start.plus(diff.times(new Q(up,base))).approx());
    if(up<base)candidates.push(start.plus(diff.times(new Q(up+1n,base))).approx());
  }
  candidates.push(endpoint);
  for(const value of candidates){
    if(!Number.isFinite(value))continue;
    const actual=decimal(value).minus(start).over(diff);
    if(actual.cmp(t)>=0&&actual.cmp(one)<=0)return {required,value,actual};
  }
  // If rounding to a model constant loses the endpoint, keep the
  // proven frontier for inspection without offering an unsafe setting.
  return {required};
}

/** Change one row of the comparison matrix, M(t)=M(0)-t e_i dᵀ.
 * For t in [0,1], d ≥ 0 preserves a common contraction vector.
 * Sherman–Morrison gives the exact box bound at every setting along
 * the segment. Intersect every limit on that same scalar t. */
export function derive(g:Matrix,env:Envelopes,i:number,reduction:Q[]){
  const col=g.map(row=>row[i]);
  const relief=dot(reduction,env.bound),loop=dot(reduction,col);
  const at=(t:Q)=>{
    const shift=t.times(relief).over(one.plus(t.times(loop)));
    return env.bound.map((v,j)=>v.minus(col[j].times(shift)));
  };
  const end=at(one);
  let step=zero;
  const binding:number[]=[];
  for(const {index:j,limit,high} of env.states){
    if(!limit||high.cmp(limit)<=0)continue;
    const excess=high.minus(limit);
    const denominator=col[j].times(relief).minus(excess.times(loop));
    if(denominator.n<=0n||denominator.cmp(excess)<0)
      return {end,reason:"The endpoint still exceeds at least one limit."};
    const t=excess.over(denominator);
    if(t.cmp(step)>0){step=t;binding.length=0;}
    if(!t.cmp(step))binding.push(j);
  }
  return {end,step,binding,at,relief,loop};
}

export function option(a:Assembly,base:Matrix,offset:Q[],r:Response,env:Envelopes,change:Design):Proposal{
  const {path,to}=change;
  const from=a.controls.get(path);
  const reject=(reason:string)=>({...change,from,reason});
  if(from===undefined||from===to)return reject("Choose a different endpoint for an independent setting.");
  if(!env.checked)return reject("Add at least one state limit.");
  if(env.status==="within")return reject("The current settings meet the declared limits.");
  try{
    const f=family(a,{},path);
    const start=decimal(from),target=decimal(to);
    const actual=f.at(start),end=f.at(target);
    if(!equal(actual.matrix,base)||!same(actual.offset,offset))return reject("The baseline equations changed.");
    if(!same(end.offset,offset))return reject("This would change the background rate.");
    const old=compare(base),next=compare(end.matrix);
    const changed=base.flatMap((row,i)=>!same(row,end.matrix[i])?[i]:[]);
    if(changed.length!==1)return reject("Choose a setting that changes one state equation.");
    const [i]=changed;
    const reduction=old[i].map((v,j)=>v.minus(next[i][j]));
    if(reduction.some((v,j)=>v.n<0n||j!==i&&base[i][j].n*end.matrix[i][j].n<0n))
      return reject("Choose an endpoint that weakens the links without reversing a sign or reducing drainage.");
    const out=derive(r.g,env,i,reduction);
    const common={...change,from,row:i,reduction,end:out.end};
    if(!out.step)return {...common,reason:out.reason};
    const suggestion=choose(start,target,out.step,to);
    const {binding,step,relief,loop}=out;
    const result={...common,...suggestion,binding,step,relief,loop};
    if(!suggestion.actual||suggestion.value===undefined)return {...result,reason:"No representable safe setting."};
    const forecast=out.at(suggestion.actual);
    const m=compare(f.at(decimal(suggestion.value)).matrix);
    if(product(m,forecast).some((x,j)=>x.plus(env.states[j].rate).n)||
      forecast.some((x,j)=>x.n<0n||x.cmp(env.bound[j])>0||env.states[j].limit&&x.cmp(env.states[j].limit!)>0)||
      product(m,r.scale).some(x=>x.n>=0n))fail("The proposed bounds failed substitution.");
    return {...result,forecast};
  }catch(e){
    if(e instanceof ModelError)return reject(e.message);
    throw e;
  }
}
