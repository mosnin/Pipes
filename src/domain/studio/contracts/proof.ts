import {canonicalJson,sha256Hex} from "../../runs/version";
import {releaseId} from "../release";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import type {Q} from "../invariance/fraction";
import {type Rule,type Form} from "./model";
import type {Bound} from "./space";
import {checkContracts,finding,type Check, type Finding} from "./study";
import {suggestions,type Difference} from "./explain";

export const sides=["boundary","local","installed"] as const;
export type Side=typeof sides[number];
export const format="fabric1.port-contracts.v1";
export const MAX_BYTES=2*1024*1024;

export function affine(p:Form){
  const terms=Array.from(p,([k,v])=>[k,v.toString()] as [string,string])
    .sort(([a],[b])=>a<b?-1:a>b?1:0);
  return Object.fromEntries(terms);
}
const vector=(p:Map<string,Q>)=>Object.fromEntries(Array.from(p,([name,x])=>[name,x.toString()]));
export function describe(r:Rule){
  return {id:r.id,name:r.name,unit:r.unit,terms:affine(r.lhs),max:r.max.toString()};
}
function bound(b:Bound){
  return {value:b.value.toString(),margin:b.margin.toString(),objective:affine(b.objective),
    point:vector(b.point),support:b.terms.map(t=>({weight:t.weight.toString(),...describe(t.row)}))};
}
function difference(d:Difference){
  return {direct:d.direct.toString(),inputs:vector(d.at),parts:d.parts.map(p=>({
    path:p.model.path,amount:p.amount.toString(),direction:affine(p.direction),
    seen:p.seen.toString(),fit:p.fit.toString()
  }))};
}
function observation(x:Check,d?:Difference){
  return {id:x.id,scope:x.scope,part:x.part,role:x.role,status:finding(x),rule:describe(x.rule),
    ...(x.boundary?{boundary:bound(x.boundary)}:{}),local:bound(x.local),installed:bound(x.installed),
    ...(d?{difference:difference(d)}:{})};
}
export type Observation=ReturnType<typeof observation>;
export type Attainment=Observation["local"];

const statusOrder:Finding[]=["violation","local","gap","blocked","verified"];
export function strongest(rows:Observation[]){
  return statusOrder.find(t=>rows.some(r=>r.status===t))??"verified";
}

export async function certify(a:Assembly){
  const source=await releaseId(a.book);
  const study=checkContracts(a);
  const {top,budget,counts,status}=study;
  const {choices,differences,limited,effort}=suggestions(study);
  const checks:Observation[]=[];
  const nodes=Array.from(study.nodes.values()).map(node=>{
    const {model:m}=node;
    const list=node.checks.map(x=>observation(x,differences.get(x.id)));
    checks.push(...list);
    const ports=(axis:typeof m.inputs)=>axis.map(p=>({...p,lo:p.lo.toString(),hi:p.hi.toString()}));
    return {path:m.path,name:m.name,definition:m.definition,children:m.branches.map(b=>b.model.path),
      status:strongest(list),count:list.length,inputs:ports(m.inputs),outputs:ports(m.outputs),
      bindings:Object.fromEntries(Array.from(node.rootInputs,([k,p])=>[k,affine(p)])),
      response:Object.fromEntries(Array.from(m.actual,([k,p])=>[k,affine(p)])),
      direct:node.direct,composed:node.composed,installed:node.installed};
  });
  const proposals=choices.map((change,i)=>({...change,id:"p"+(i+1)}));
  const totals={
    solves:budget.queries+effort.queries,pivots:budget.pivots+effort.pivots,
    operations:budget.operations+effort.operations,expansion:study.work.used
  };
  const body={format,source,status,counts,direct:top.direct,composed:top.composed,installed:top.installed,
    nodes,checks,proposals,limited,totals};
  const data=canonicalJson(body);
  if(new TextEncoder().encode(data).length>MAX_BYTES)
    fail("The contract evidence exceeds 2 MiB. Start with a smaller subsystem.");
  const expected="pc_"+await sha256Hex(data);
  return {...body,expected};
}
export type Proof=Awaited<ReturnType<typeof certify>>;
export type Section=Proof["nodes"][number];
export type Proposal=Proof["proposals"][number];
