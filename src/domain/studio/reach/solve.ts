import {z} from "zod";
import type {Assembly} from "../assemble";
import {fail,type Propagation} from "../format";
import {type Q,zero} from "../invariance/fraction";
import {problem} from "../propagation/study";
import {bits,hi,intervalKernel,lo,order,real,round} from "./interval";
import {budget,clock,distance,powers,shape,sum} from "./bounds";
import {compress,replay} from "./replay";

export const request=z.strictObject({
  count:z.number().int().min(64).max(4096).optional(),refine:z.number().int().min(0).max(5).optional(),
  target:z.number().int().min(0).max(15).optional(),stop:z.enum(["first","peak"]).optional()
});
export type Request=z.input<typeof request>;
export type Status="breach"|"within"|"open"|"finite"|"unrated";
function verdict(limit:Q|undefined,l:Q,h:Q,end?:Q):Status{
  if(!limit)return "unrated";
  if(l.cmp(limit)>0)return "breach";
  if(h.cmp(limit)>0)return "open";
  if(!end)return "finite";
  return end.cmp(limit)<=0?"within":"open";
}
function summary(list:Status[]){
  return (["breach","open","finite","within","unrated"] as const).find(s=>list.includes(s))!;
}
export function solve(a:Assembly,options:Request={},raw?:Propagation){
  const parsed=request.safeParse(options);
  if(!parsed.success)fail("Choose a valid load grid, target and replay length.");
  const {f,states:coordinates,plan,matrix,rates,limits}=problem(a,raw);
  const q=parsed.data,n=matrix.length;
  const grid=shape(n);
  const count=q.count??grid.count,refine=q.refine??grid.refine;
  const target=q.target??Math.max(0,limits.findIndex(x=>!!x)),stop=q.stop??"first";
  if(!budget(n,count))fail("Use 64 to 4096 cells in powers of two within the work budget.");
  if(target>=n)fail("Choose a target in the current system.");
  const k=intervalKernel(matrix,refine),turns=powers(k,count);
  const result=sum(k,turns,count,rates,limits,target);
  const states=result.states.map((s,i)=>{
    const rate=rates[i],limit=limits[i];
    const tail=result.tail?.[i];
    const lower=distance(k,s.lower),upper=distance(k,s.upper),constant=distance(k,s.fixed);
    const fixedBound=distance(k,lo(s.constant,s.upper));
    const after=tail===undefined?undefined:distance(k,tail);
    const peak=after?upper.plus(after):undefined;
    const fixedPeak=tail===undefined?undefined:distance(k,lo(s.upper+tail,hi(s.constant,s.atEnd+tail)));
    if(peak&&fixedPeak&&(peak.cmp(lower)<0||fixedPeak.cmp(constant)<0))fail("Inconsistent tail bounds.");
    const status=verdict(limit,lower,upper,peak);
    const fixedStatus=verdict(limit,constant,fixedBound,fixedPeak);
    return {i,rate,limit,status,fixedStatus,lower,upper,peak,after,constant,fixedBound,fixedPeak,
      changeRequired:status==="breach"&&fixedStatus==="within",
      safeUntil:limit?clock(k,s.possible?s.possible-1:count):undefined,
      hitBy:s.first?clock(k,s.first):undefined};
  });
  const status=summary(states.map(s=>s.status));
  const fixedStatus=summary(states.map(s=>s.fixedStatus));
  const changing=states.filter(s=>s.changeRequired).map(s=>s.i);
  const i=target;
  const row=result.states[i];
  const take=stop==="first"&&row.first?row.first:count;
  const steps=compress(result.history,take);
  const path=replay(k,turns,rates,steps,take,i);
  const final=path.final[i];
  if(row.first&&final.low.cmp(limits[i]!)<=0)fail("The forward replay did not reproduce a strict breach. Try a finer grid.");
  if(final.low.cmp(states[i].upper)>0||final.high.cmp(zero)<0)fail("The replay escaped its upper bound.");
  const contributions=result.edge.map(({lo,high},j)=>({j,low:distance(k,lo>>bits),high:distance(k,round(high))}));
  return {plan,coordinates,unit:f.unit,matrix,grid:{count,refine,target,stop},
    step:k.step,horizon:clock(k,count),q:real(result.q),tail:!!result.tail,
    kernel:{bits:Number(bits),order,factor:k.factor,eps:k.eps},
    status,fixedStatus,changing,states,contributions,samples:result.samples,path};
}
export type Analysis=ReturnType<typeof solve>;
