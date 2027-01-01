import { fail } from "../format";
import { eachRound, inspectRound, tally, type Topology, type Wave } from "./waves";

export type Fact = {
  kind:"measured"|"failed"|"unresolved"; value?:number; coarse?:number; drift?:number;
  reason?:"negative"|"capacity"|"criteria"|"event"|"sequence"|"drift"|"simulation";
};
type Verdict = "meets"|"outside"|"unresolved";
type Check = { status:Verdict; value?:number };
type RecordAt = {
  all:bigint; meets:bigint; possible:bigint;
  best?:{ value:number; from:number };
};
export type Level = {
  rounds:number; all:string; meets:string; unresolved:string; best?:number; within:boolean;
};
export type Review = {
  from:number; to:number; jobs:number[]; staff:number; cases:number[];
  status:Verdict; witness:number; worst?:number;
};
const empty=():RecordAt=>({all:0n,meets:0n,possible:0n});
const better=(g:Topology,x:number,y:number)=>g.rule.direction==="minimum"?x>y:x<y;

export function evaluateCase(g:Topology,fact:Fact):Check {
  const {bound,direction}=g.rule;
  if(fact.kind==="unresolved")return {status:"unresolved"};
  if(fact.kind==="failed")return {status:"outside"};
  if(!Number.isFinite(fact.value)||!Number.isFinite(fact.coarse))
    fail("Each resolved case needs two finite readings.");
  const value=(direction==="minimum"?Math.min:Math.max)(fact.value!,fact.coarse!);
  return {status:better(g,bound,value)?"outside":"meets",value};
}

function weakest(g:Topology,checks:Check[],wave:Wave) {
  let status:Verdict="meets",worst:number|undefined,witness=wave.from;
  let failed:number|undefined,unknown:number|undefined;
  for(const i of wave.corners){
    const item=checks[i];
    if(item.status==="outside"){
      status="outside";
      if(item.value===undefined)failed??=i;
    }else if(item.status==="unresolved"){
      if(status==="meets")status="unresolved";
      unknown??=i;
    }
    if(item.value!==undefined&&(worst===undefined||better(g,worst,item.value))){
      worst=item.value;
      witness=i;
    }
  }
  return {
    status,witness:failed??(status==="outside"?witness:unknown??witness),
    worst:failed===undefined&&unknown===undefined?worst:undefined
  };
}

function review(g:Topology,checks:Check[],wave:Wave):Review {
  return {from:wave.from,to:wave.to,jobs:wave.jobs,staff:wave.staff,cases:wave.corners,...weakest(g,checks,wave)};
}
export function trial(g:Topology,facts:Fact[],from:number,paths:string[]) {
  return review(g,facts.map(t=>evaluateCase(g,t)),inspectRound(g,from,paths));
}

export function search(g:Topology,facts:Fact[]) {
  const {plan,rule}=g;
  if(facts.length!==plan.masks.length)fail("Check every permitted intermediate combination.");
  const stats=tally(),limit=rule.rounds??plan.factors.length;
  const checks=facts.map(t=>evaluateCase(g,t));
  const table:Array<Array<RecordAt|undefined>>=facts.map(()=>[]);
  const initial=checks[0];
  table[0][0]={
    all:1n,meets:BigInt(initial.status==="meets"),possible:BigInt(initial.status!=="outside"),
    best:initial.value===undefined?undefined:{value:initial.value,from:0}
  };
  const reach=Array<number>(facts.length).fill(-1);
  let hazard:Review|undefined,firstStop:Review|undefined;
  for(const from of g.order){
    const row=table[from];
    if(!row.length)continue;
    reach[from]=row.findIndex(t=>t&&t.meets>0n);
    if(from===1)continue;
    eachRound(g,from,stats,wave=>{
      const to=wave.to,end=table[to],{status,worst}=weakest(g,checks,wave);
      if(reach[from]>=0&&reach[from]<limit&&status!=="meets"){
        if(!firstStop)firstStop=review(g,checks,wave);
        if(checks[to].status==="meets"&&status==="outside"&&
          (!hazard||g.ranks[from]<g.ranks[hazard.from]||
            g.ranks[from]===g.ranks[hazard.from]&&wave.jobs.length<hazard.jobs.length))
          hazard=review(g,checks,wave);
      }
      // Each prefix schedule can be extended by this one set of jobs.
      // Finishing orders within the set are obligations, not extra plans.
      // Track all counts. A weaker prefix can still tie after a later dip.
      for(let k=0;k<row.length;k++){
        const a=row[k];
        if(!a)continue;
        const b=end[k+1]??(end[k+1]=empty());
        b.all+=a.all;
        if(status==="meets")b.meets+=a.meets;
        if(status!=="outside")b.possible+=a.possible;
        // The best bottleneck at a fixed prefix and round count suffices:
        // extending by the same minimum cannot reverse the ordering.
        if(a.best&&worst!==undefined){
          const value=better(g,a.best.value,worst)?worst:a.best.value;
          if(!b.best||better(g,value,b.best.value))b.best={value,from};
        }
      }
    });
  }
  let best=0,first=0,meets=0n,unresolved=0n,total=0n;
  const levels:Level[]=[];
  for(let k=1;k<=plan.factors.length;k++){
    const r=table[1][k]??empty();
    const open=r.possible-r.meets;
    levels.push({rounds:k,all:String(r.all),meets:String(r.meets),unresolved:String(open),
      ...(r.best&&{best:r.best.value}),within:k<=limit});
    if(r.meets>0n&&!first)first=k;
    if(k>limit)continue;
    total+=r.all;meets+=r.meets;unresolved+=open;
    if(r.meets>0n){
      if(!r.best||better(g,rule.bound,r.best.value))fail("The plan totals disagree with the required limit.");
      if(!best||rule.goal==="reserve"&&better(g,r.best.value,table[1][best]!.best!.value))best=k;
    }
  }
  const steps:Review[]=[];
  let at=1;
  for(let k=best;k>0;k--){
    const prev=table[at][k]!.best!.from;
    const delta=plan.masks[at]^plan.masks[prev];
    const paths=plan.factors.filter((_,i)=>(delta&(1n<<BigInt(i)))!==0n);
    const round=review(g,checks,inspectRound(g,prev,paths));
    if(round.to!==at||round.status!=="meets"||round.staff>rule.agents)fail("Unable to replay the selected plan.");
    steps.push(round);
    at=prev;
  }
  if(best&&at!==0)fail("The reconstructed plan does not start at the baseline.");
  const status=meets===0n?(unresolved===0n?"blocked":"unknown"):unresolved===0n?"optimal":"feasible";
  const negative=reach.filter(x=>x<0||x>limit).length;
  return {
    status,stats,levels,steps:steps.reverse(),reach,checked:facts.length,reachable:facts.length-negative,
    meets:String(meets),unresolved:String(unresolved),total:String(total),limit,
    ...(best?{best,guarantee:table[1][best]!.best!.value}:{}),
    ...(first?{first}:{}),...(hazard?{hazard}:{}),...(firstStop?{firstStop}:{})
  } as const;
}
export type Schedule=ReturnType<typeof search>;
