import { z } from "zod";
import { reserveTotal } from "../capacity";
import { address, fail } from "../format";
import { type Plan } from "../contributions/orders";

const relation=z.tuple([address,address]);
export const policy=z.strictObject({
  direction:z.enum(["minimum","maximum"]).default("minimum"),
  bound:z.number().finite(),
  agents:z.number().int().min(1).max(64).default(4),
  workers:z.record(address,z.number().int().min(1).max(64)).default({}),
  before:z.array(relation).max(2016).default([]),
  apart:z.array(relation).max(2016).default([]),
  rounds:z.number().int().min(1).max(64).optional(),
  goal:z.enum(["fastest","reserve"]).default("fastest")
});
export type Policy=z.output<typeof policy>;
export type Rules=z.input<typeof policy>;
export type Topology=ReturnType<typeof compile>;
export const variationLimits={edges:210000,checks:24_000_000,width:11} as const;
export const bit=(n:number)=>1n<<BigInt(n);
export const includes=(mask:bigint,i:number)=>(mask&bit(i))!==0n;

export function compile(plan:Plan,settings:unknown) {
  const parsed=policy.safeParse(settings);
  if(!parsed.success)fail("Choose a finite bound, one to 64 agents, whole team sizes and valid pairs of installed settings.");
  const rule=parsed.data;
  const ix=new Map(plan.factors.map((p,i)=>[p,i]));
  const pos=(path:string)=>ix.get(path)??fail("Use a changed setting in the release rules. Check "+path+".");
  const prior=plan.factors.map(()=>0n),apart=prior.slice();
  const people=plan.factors.map(()=>1);
  for(const [p,v] of Object.entries(rule.workers))people[pos(p)]=v;
  for(const type of ["before","apart"] as const){
    for(const [a,b] of rule[type]){
      const i=pos(a),j=pos(b);
      if(i===j)fail("Choose two different changes for each rule.");
      const table=type==="before"?prior:apart;
      if(includes(table[j],i))fail("Remove the repeated "+type+" rule.");
      table[j]|=bit(i);
      if(type==="apart")table[i]|=bit(j);
    }
  }
  let done=0n;
  for(;;){
    const start=done;
    for(const [i,mask] of prior.entries())if((done&mask)===mask)done|=bit(i);
    if(start===done)break;
  }
  if(done!==plan.masks[1])fail("The before rules contain a cycle. No change in that cycle can go first.");

  const moves=plan.masks.map(()=>new Int32Array(people.length).fill(-1));
  for(const row of plan.rows){
    if(row.children.length)continue;
    const i=pos(row.path);
    for(const e of row.edges)moves[e.before][i]=e.after;
  }
  const ranks=plan.masks.map(mask=>plan.factors.reduce((n,_,i)=>n+Number(includes(mask,i)),0));
  const order=ranks.map((_,i)=>i).sort((a,b)=>ranks[a]-ranks[b]);
  const cases=new Map(plan.masks.map((b,i)=>[b,i]));
  const choices=moves.map((row,from)=>{
    const jobs:number[]=[];
    for(let j=0;j<row.length;j++)if(row[j]>=0&&(plan.masks[from]&prior[j])===prior[j])jobs.push(j);
    return jobs;
  });
  return {plan,rule,prior,apart,people,pos,moves,ranks,order,cases,choices};
}

export function tally(){return {examined:0,rounds:0,checks:0};}
export type Tally=ReturnType<typeof tally>;
function count(stats:Tally,n:number){
  stats.checks+=n;
  if(stats.checks>variationLimits.checks)fail("The parallel check exceeds its work limit. Lower the number of agents or split the comparison.");
}

// Corners are indexed by the subset of jobs that have completed. Adding
// a dimension requires all new vertical edges and the entire parallel
// face opposite the old one. Every earlier job must remain enabled there.
// A missing face rules out every superset of this candidate batch.
function extend(g:Topology,stats:Tally,jobs:number[],corners:number[],j:number){
  const next:number[]=[];
  for(let i=0;i<corners.length;i++){
    count(stats,1);
    const to=g.moves[corners[i]][j];
    if(to<0)return;
    for(let bits=i;bits;bits&=bits-1){
      const step=bits&-bits;
      count(stats,1);
      if(g.moves[next[i^step]][jobs[31-Math.clz32(step)]]!==to)return;
    }
    next.push(to);
  }
  return corners.concat(next);
}

export type Wave={from:number;to:number;jobs:number[];corners:number[];staff:number};
export function eachRound(g:Topology,from:number,stats:Tally,visit:(wave:Wave)=>void) {
  const choices=g.choices[from];
  function more(at:number,mask:bigint,staff:number,jobs:number[],corners:number[]){
    for(let k=at;k<choices.length;k++){
      const j=choices[k],needed=staff+g.people[j];
      stats.examined++;
      count(stats,1);
      if(needed>g.rule.agents||(g.apart[j]&mask)!==0n)continue;
      const next=extend(g,stats,jobs,corners,j);
      if(!next)continue;
      if(++stats.rounds>variationLimits.edges||jobs.length>=variationLimits.width)
        fail("The number of distinct rounds exceeds the search limit. Reduce the number of agents.");
      const members=jobs.concat(j);
      visit({from,to:next.at(-1)!,jobs:members,corners:next,staff:needed});
      more(k+1,mask|bit(j),needed,members,next);
    }
  }
  more(0,0n,0,[],[from]);
}

export function inspectRound(g:Topology,from:number,paths:string[]) {
  const mask=g.plan.masks[from];
  if(mask===undefined||!paths.length||paths.length>variationLimits.width)
    fail("Select a case and one to eleven settings.");
  const jobs:number[]=[];
  let staff=0,picked=0n,corners=[from];
  const stats=tally();
  for(const path of paths){
    const j=g.pos(path);
    if(includes(mask,j)||includes(picked,j))fail("Already changed or repeated in this round. Check "+path+".");
    if((g.prior[j]&mask)!==g.prior[j])fail("An earlier round must confirm every prerequisite for "+path+".");
    if(g.apart[j]&picked)fail("The separation rules require a different round for "+path+".");
    staff+=g.people[j];
    if(staff>g.rule.agents)fail("The selected changes exceed the available agent count.");
    const next=extend(g,stats,jobs,corners,j);
    if(!next)fail("This group would interleave changes across a system boundary. Check the hierarchy.");
    picked|=bit(j);
    jobs.push(j);
    corners=next;
  }
  // Verify the chosen round with the same checked integer fold used for
  // project reservations. Keep the local runtime out of portable evidence.
  const replay=reserveTotal(jobs.map(j=>g.people[j]),g.rule.agents);
  if(!replay.fits||replay.total!==staff)fail("The staffing replay disagrees with the selected round.");
  return {from,to:corners.at(-1)!,jobs,corners,staff};
}
