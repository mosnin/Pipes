import {fail} from "../format";
import {one,zero,Q} from "../invariance/fraction";
import {abs,dot,max,product,type Matrix,type Response} from "./matrix";

export type Reading="within"|"breach"|"open"|"unrated";

export function factor(values:Q[],limits:(Q|undefined)[]){
  let multiple:Q|undefined;
  let tied:number[]=[];
  for(let i=0;i<limits.length;i++){
    const v=values[i],limit=limits[i];
    if(!limit||!v.n)continue;
    const f=limit.over(v);
    if(!multiple||multiple.cmp(f)>0){multiple=f;tied=[i];}
    else if(!multiple.cmp(f))tied.push(i);
  }
  return {multiple,tied};
}

export function classify(v:Q,steady:Q,limit?:Q):Reading{
  if(!limit)return "unrated";
  if(v.cmp(limit)<=0)return "within";
  return steady.cmp(limit)>0?"breach":"open";
}

/** At k / alpha time units the distance from a constant-input
 * equilibrium is at most scale_i * amplitude * exp(-k). We check a
 * conservative crossing using exp(-k) < 2^-k, entirely with integers. */
export function crossing(decay:Q,weight:Q,amplitude:Q,gap:Q){
  if(gap.n<=0n)fail("A finite crossing needs a positive gap.");
  const top=amplitude.n*weight.n*gap.d;
  const bottom=amplitude.d*weight.d*gap.n;
  let k=1n;
  while(top>=(bottom<<k))k++;
  const at=one.over(decay).times(new Q(k));
  return {k:Number(k),at};
}

export function envelopes(matrix:Matrix,r:Response,rates:Q[],limits:(Q|undefined)[]){
  const bound=product(r.g,rates);
  const low=product(r.signed.map(row=>row.map(abs)),rates);
  const amp=bound.map((x,i)=>x.over(r.scale[i])).reduce(max);
  const upper=factor(bound,limits),lower=factor(low,limits);
  const states=bound.map((high,i)=>{
    const floor=low[i],limit=limits[i],status=classify(high,floor,limit);
    const over=limit?floor.minus(limit):undefined;
    const d=matrix[i][i].neg();
    const response=r.g[i][i];
    if(d.n<=0n||response.n<=0n)fail("Loss rates must be positive.");
    // Close the return paths through every other state. At a unit forcing
    // at i, x_i = 1 / (d - sum_j |a_ij| G_ji/G_ii).
    const back=d.minus(one.over(response));
    const indirect=matrix[i].reduce((sum,a,j)=>j===i?sum:sum.plus(abs(a).times(r.g[j][i])),zero);
    if(indirect.cmp(back.times(response))||back.n<0n)fail("The return fraction did not balance.");
    return {index:i,status,rate:rates[i],limit,high,floor,margin:limit?.minus(high),
      weight:r.scale[i],drain:d,back,returned:back.over(d),multiplier:d.times(response),
      ...(over&&over.n>0n?{crosses:crossing(r.decay,r.scale[i],amp,over)}:{})};
  });
  const breached=states.filter(x=>x.status==="breach").map(x=>x.index);
  const open=states.filter(x=>x.status==="open").map(x=>x.index);
  const checked=states.filter(x=>x.status!=="unrated").length;
  const status:Reading=breached.length?"breach":open.length?"open":checked?"within":"unrated";
  return {bound,states,amp,upper,lower,status,breached,open,checked};
}

export function witness(r:Response,rates:Q[],target:number){
  const forcing=r.signed[target].map((q,i)=>q.n<0n?rates[i].neg():q.n?rates[i]:zero);
  const steady=product(r.signed,forcing);
  if(steady[target].cmp(dot(r.signed[target].map(abs),rates)))fail("The stated load did not reach the constant-input bound.");
  return {forcing,steady};
}

export type Envelopes=ReturnType<typeof envelopes>;
