import { z } from "zod";
import { attemptsFor, invalid, parse, type Plan, type Task } from "./plan";
import { pathsOf, type Path } from "./paths";
import { type Hierarchy, instanceOf } from "./hierarchy";
import { reserveTotal } from "@/domain/studio/capacity";

const whole = (n:number) => z.number().int().nonnegative().max(n);
export const envelopeSchema = z.strictObject({
  budgetMicros:whole(1_000_000_000_000).optional(),
  leases:whole(1024).optional(), reviews:whole(128).optional(), actions:whole(128).optional()
});
export type Envelope = z.input<typeof envelopeSchema>;
export const resources = ["budgetMicros","leases","reviews","actions"] as const;
export type Resource = typeof resources[number];
export type Basis = "initial" | "reserve";
export type Demand = Record<Resource,number>;
type Obligation = { index:number; id:string; location:string; predecessors:string[]; demand:Demand };
type Limits = Envelope & {budgetMicros:number};
const fits = (d:Demand,c:Limits) => resources.every(k=>c[k]===undefined || d[k]<=c[k]!);
const empty = ():Demand => ({budgetMicros:0,leases:0,reviews:0,actions:0});
function sum(tasks:Iterable<Obligation>) {
  const total = empty();
  for(const row of tasks) for(const k of resources) total[k]+=row.demand[k];
  return total;
}
function limitsOf(plan:Plan,requested:unknown) {
  const caps=parse(envelopeSchema,requested);
  if(caps.budgetMicros!==undefined && caps.budgetMicros>plan.policy.budgetMicros)
    invalid("Choose a budget within the released project ceiling.");
  return {...caps,budgetMicros:caps.budgetMicros??plan.policy.budgetMicros};
}

// Count successful, unchallenged execution at each declared task limit,
// then reserve every permitted read attempt and vote. Human decisions and
// local comparisons never create leases or charge the project ledger.
function demand(t:Task,plan:Plan,basis:Basis):Demand {
  const human=t.kind==="approval";
  const leases=t.kind==="rule" || t.kind==="merge" || human ? 0 :
    basis==="reserve" ? attemptsFor(t,plan.policy) : Math.ceil((t.voteLimit??1)/2);
  return {budgetMicros:t.costMicros*leases,leases,reviews:Number(human),actions:Number(t.effect==="external")};
}

function obligations(plan:Plan,h:Hierarchy|undefined,path:Path,basis:Basis) {
  const inactive=new Set(path.skipped);
  return plan.tasks.flatMap((task,i):Obligation[]=>inactive.has(task.id) ? [] : [{
    index:i+1,id:task.id,location:instanceOf(h,task.id)?.path??"",
    predecessors:task.needs.filter(x=>!inactive.has(x)),demand:demand(task,plan,basis)
  }]);
}

function closure(rows:Obligation[]) {
  const byId=new Map<string,Set<Obligation>>();
  const roots=new Set<string>();
  for(const row of rows) {
    const bundle=new Set([row]);
    for (const k of row.predecessors) {
      for(const origin of byId.get(k)??[]) bundle.add(origin);
      roots.delete(k);
    }
    byId.set(row.id,bundle);
    roots.add(row.id);
  }
  return [...roots].map(id=>({id,demand:sum(byId.get(id)!)}));
}

// One minimum-cardinality witness for the overrun. No shorter subset can
// exceed the cap since the k largest charges maximize every prefix sum.
function conflict(rows:Obligation[],key:Resource,limit:number) {
  let total=0;
  const contributors=[];
  for(const item of [...rows].sort((a,b)=>b.demand[key]-a.demand[key] || a.index-b.index)) {
    if(total>limit) break;
    total+=item.demand[key];
    contributors.push({task:item.id,path:item.location,amount:item.demand[key]});
  }
  return {total,contributors};
}

function audit(rows:Obligation[],limits:Limits) {
  const total=sum(rows);
  const checks=resources.flatMap(resource=>{
    const limit=limits[resource];
    if(limit===undefined) return [];
    const verified=reserveTotal(rows.map(r=>r.demand[resource]),limit);
    return [{resource,...verified,margin:limit-verified.total,
      ...(!verified.fits ? {witness:conflict(rows,resource,limit)} : {})}];
  });
  const ok=fits(total,limits);
  const roots=ok?[]:closure(rows);
  return {total,checks,ok,jointOnly:!ok && roots.every(r=>fits(r.demand,limits)),
    failedExits:roots.filter(r=>!fits(r.demand,limits)).map(r=>r.id)};
}

export function assessEnvelope(plan:Plan,h?:Hierarchy,options:Envelope={}) {
  const limits=limitsOf(plan,options);
  const paths=pathsOf(plan).map((path,index)=>{
    const reserveRows=obligations(plan,h,path,"reserve");
    const initial=audit(obligations(plan,h,path,"initial"),limits);
    const reserve=audit(reserveRows,limits);
    return {path:index+1,decisions:path.decisions,tasks:reserveRows.length,initial,reserve};
  });
  const peak=(basis:Basis) => {
    const d=empty();
    for(const p of paths) for(const k of resources) d[k]=Math.max(d[k],p[basis].total[k]);
    return d;
  };
  const first=paths.filter(p=>p.initial.ok).length;
  const funded=paths.filter(p=>p.reserve.ok).length;
  return {limits,total:paths.length,first,funded,initial:peak("initial"),reserve:peak("reserve"),paths};
}

export type EnvelopeReport=ReturnType<typeof assessEnvelope>;

const aliases:Record<Resource,string>={budgetMicros:"usd_micros",leases:"leases",reviews:"human_reviews",actions:"external_actions"};
/** Materialize exactly ONE route for Systems Pro. Repeated occurrences get
 * separate IDs. Shared prerequisites keep one ID. Splitting individual
 * attempts keeps every amount within the verifier's 10^12 input ceiling. */
export function proObligations(plan:Plan,version:string,options:Envelope,path:number,basis:Basis) {
  const limits=limitsOf(plan,options);
  const route=pathsOf(plan)[path-1];
  if(!route || !Number.isInteger(path) || !["initial","reserve"].includes(basis)) invalid("Choose one route and charge basis.");
  const rows=obligations(plan,undefined,route,basis);
  const last=new Map<string,string>();
  const nodes:Record<string,{requires?:string[];uses:Record<string,number>}>={};
  const keys=resources.filter(k=>limits[k]!==undefined);
  const encode=(d:Demand|Limits)=>Object.fromEntries(keys.map(k=>[aliases[k],d[k]!]));
  for(const r of rows) {
    const n=Math.max(1,r.demand.leases);
    const unit=encode({...r.demand,leases:Number(!!r.demand.leases),budgetMicros:r.demand.budgetMicros/n});
    let requires=r.predecessors.map(id=>last.get(id)!);
    for(let a=1;a<=n;a++) {
      const key="t"+r.index+"_a"+a;
      nodes[key]={uses:unit,...(requires.length?{requires}:{})};
      last.set(r.id,key);
      requires=[key];
    }
  }
  const id=/^bp_[a-f0-9]{20,32}$/.test(version)?version:"draft";
  const suffix=resources.map(k=>limits[k]??"x").join("_");
  return {schema:"systems.composition.v1",case:"fabric1_"+id+"_"+basis+"_p"+path+"_"+suffix,revision:1,
    limits:encode(limits),nodes,evidence:{}};
}

export function compactEnvelope(report:EnvelopeReport,path?:number) {
  const {paths,...summary}=report;
  const detail=path===undefined ? paths.find(p=>!p.initial.ok)??paths.find(p=>!p.reserve.ok)??paths[0] : paths[path-1];
  if(!detail) invalid("Choose a path in this version.");
  const brief=(result:typeof detail.reserve)=>({total:result.total,ok:result.ok,
    ...(result.ok ? {} : {jointOnly:result.jointOnly,failedExits:result.failedExits.slice(0,5)}),
    checks:result.checks.map(({resource,margin,engine,scale,witness})=>({resource,margin,engine,scale,
      ...(witness?{witnessCount:witness.contributors.length,top:witness.contributors.slice(0,4)}:{})}))});
  return {...summary,path:detail.path,decisions:detail.decisions,active:detail.tasks,
    detail:{initial:brief(detail.initial),reserve:brief(detail.reserve)}};
}

const querySchema=envelopeSchema.extend({
  path:z.number().int().min(1).max(32).optional(),
  pro:z.enum(["initial","reserve"]).optional()
});
export function inspectEnvelope(plan:Plan,h:Hierarchy|undefined,version:string,request:unknown) {
  const {path,pro,...limits}=parse(querySchema,request);
  if(pro && !path) invalid("Select a path to export to Systems Pro.");
  if(pro && path) return proObligations(plan,version,limits,path,pro);
  return compactEnvelope(assessEnvelope(plan,h,limits),path);
}
