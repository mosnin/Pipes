import {z} from "zod";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {sliceNetwork,type Statement} from "../failure/network";

export const limits={
  classes:24,policies:8,periods:48,states:8192,mean:64,work:110_000_000,gateVisits:4_000_000
} as const;
const id=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/).refine(k=>!Object.hasOwn(Object.prototype,k)&&k!=="responsive");
const title=z.string().trim().min(1).max(80);
const rate=z.number().min(1e-8).max(10000);
const group=z.strictObject({
  id,name:title,causes:z.array(z.string().min(1).max(2200)).min(1).max(192),
  failPerHour:z.union([rate,z.literal(0)]),repairPerHour:rate,failed:z.number().int().min(0).max(192)
});
const policy=z.strictObject({id,name:title,priority:z.array(id).min(1).max(limits.classes)});
export const repairSchema=z.strictObject({
  hours:z.number().min(1/60).max(8760),reviews:z.number().int().min(1).max(limits.periods),
  crews:z.number().int().min(1).max(192),groups:z.array(group).min(1).max(limits.classes),
  policies:z.array(policy).min(1).max(limits.policies),limitMinutes:z.number().nonnegative().max(525600).optional()
});
export type RepairModel=z.output<typeof repairSchema>;
export type Group=RepairModel["groups"][number];
export type Rule=RepairModel["policies"][number];

type Formula={threshold:number;inputs:number[];cause:number};

// Prove exchangeability before identifying two configurations. Relabel
// one pair of independent causes and compare the exact rooted expressions
// modulo input order at each threshold gate. Equal rates are assigned once
// per group. Checks may be conservative, but never depend on sampled states.
function compile(nodes:Map<string,Statement>,root:string,groups:Group[]){
  const positions=new Map<string,number>();
  for(const g of groups)for(const key of g.causes)positions.set(key,positions.size);
  const ids=new Map<string,number>(),rules:Formula[]=[];
  for(const n of nodes.values()){
    ids.set(n.path,rules.length);
    if(n.kind==="event")rules.push({threshold:1,inputs:[],cause:positions.get(n.key)??fail("Missing rate for "+n.key+".")});
    else rules.push({threshold:n.threshold,inputs:n.inputs.map(k=>ids.get(k)!),cause:-1});
  }
  const last=ids.get(root)!;
  const table=new Map<string,number>();
  const expr=new Int32Array(rules.length);
  function identity(a:number,b:number){
    for(let i=0;i<rules.length;i++){
      const {cause,threshold,inputs}=rules[i];
      if(cause>=0)expr[i]=-(1+(cause===a?b:cause===b?a:cause));
      else{
        const key=threshold+"/"+inputs.map(k=>expr[k]).sort((x,y)=>x-y).join(",");
        let code=table.get(key);
        if(code===undefined){code=table.size+1;table.set(key,code);}
        expr[i]=code;
      }
    }
    return expr[last];
  }
  const base=identity(-1,-1);
  for(const g of groups){
    const first=positions.get(g.causes[0])!;
    for(const key of g.causes.slice(1))if(identity(first,positions.get(key)!)!==base)
      fail("Keep "+g.causes[0]+" and "+key+" in separate groups. They have different roles in the failure tree.");
  }
  const bits=new Uint8Array(positions.size),truth=new Uint8Array(rules.length);
  let at=0;
  const start=groups.map(g=>{const v=at;at+=g.causes.length;return v;});
  return (counts:number[])=>{
    for(let i=0;i<groups.length;i++){
      const n=start[i],end=n+groups[i].causes.length;
      bits.fill(1,n,n+counts[i]);
      bits.fill(0,n+counts[i],end);
    }
    for(let i=0;i<rules.length;i++){
      const {cause,threshold,inputs}=rules[i];
      if(cause>=0)truth[i]=bits[cause];
      else{
        let total=0;
        for(const k of inputs)total+=truth[k];
        truth[i]=Number(total>=threshold);
      }
    }
    return truth[last];
  };
}

export function indexModel(a:Assembly,path:string,input:unknown){
  const check=repairSchema.safeParse(input);
  if(!check.success)fail("Check the study input at "+(check.error.issues[0]?.path.join(".")||"the root")+". Use nonnegative hourly failure rates and positive hourly repair rates.");
  const model=check.data;
  const {groups,policies,crews,reviews,hours}=model;
  const network=sliceNetwork(a,path);
  const all=new Set(network.sources.map(s=>s.key));
  const seen=new Set<string>(),assigned=new Set<string>();
  let states=1,initial=0;
  const steps:number[]=[],sizes:number[]=[];
  for(const g of groups){
    if(seen.has(g.id))fail("Choose a unique group ID for "+g.name+".");
    seen.add(g.id);
    for(const c of g.causes){
      if(!all.has(c))fail("Unknown cause "+c+" at this boundary.");
      if(assigned.has(c))fail("Use the cause "+c+" only once, including shared causes.");
      assigned.add(c);
    }
    if(g.failed>g.causes.length)fail("Too many starting faults in "+g.name+".");
    steps.push(states);sizes.push(g.causes.length);
    initial+=states*g.failed;
    states*=g.causes.length+1;
    if(states>limits.states)fail("More than "+limits.states+" count states. Use smaller boundaries or combine interchangeable parts.");
  }
  for(const c of all)if(!assigned.has(c))fail("Declare hourly rates for "+c+".");
  if(crews>all.size)fail("Use at most one crew per independent cause.");
  if(new Set(policies.map(p=>p.id)).size!==policies.length)fail("Choose unique policy IDs.");
  const ordering=policies.map(p=>{
    if(p.priority.length!==groups.length||new Set(p.priority).size!==groups.length||p.priority.some(k=>!seen.has(k)))
      fail("List each group exactly once in "+p.name+".");
    return p.priority.map(k=>groups.findIndex(g=>g.id===k));
  });
  const visits=[...network.nodes.values()].reduce((n,t)=>n+(t.kind==="event"?1:1+t.inputs.length),0);
  if(visits*states>limits.gateVisits)fail("Reduce the number of gate inputs or count states.");
  const evaluate=compile(network.nodes,network.root,groups);
  const decode=(s:number)=>steps.map((stride,i)=>Math.floor(s/stride)%(sizes[i]+1));
  const counts=Array.from({length:states},(_,s)=>decode(s));
  const down=Uint8Array.from(counts,evaluate);
  const failed=Uint8Array.from(counts,ns=>ns.reduce((a,b)=>a+b,0));
  const dt=hours/reviews;
  const slots=groups.length;
  const dispatch=dispatcher(counts,ordering,crews);
  return {model,path,root:network.root,groups,policies,states,counts,down,failed,dt,slots,initial,steps,sizes,ordering,
    raw:(1n<<BigInt(all.size)).toString(),dispatch,causes:all.size,shared:network.sources.filter(s=>s.locations.length>1).map(s=>s.key)};
}
export function dispatcher(counts:number[][],ordering:number[][],crews:number){
  return function dispatch(s:number,mode:number,capacity=crews){
    const teams=Array<number>(ordering[mode].length).fill(0);
    let left=capacity;
    for(const i of ordering[mode]){
      teams[i]=Math.min(counts[s][i],left);
      left-=teams[i];
      if(!left)break;
    }
    return teams;
  };
}
export type Index=ReturnType<typeof indexModel>;
