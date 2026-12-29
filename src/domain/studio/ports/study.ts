import {z} from "zod";
import type {Port} from "@/domain/dynamics/types";
import {address,BOUNDS,fail,identifier,join} from "../format";
import {boundary,contains,type Structure,type Item} from "../structure/tree";
import {mounted,thresholds,never,visitCost,evidence,type Network} from "./reach";

export const rootPath=z.union([address,z.literal("")]);
export const checks=["inside","through","either","neither","no-return","separate","same"] as const;
export const rule=z.strictObject({from:identifier,to:identifier,expect:z.enum(checks)});
export const settings=z.strictObject({
  focus:rootPath,
  fromPort:identifier.optional(),toPort:identifier.optional(),
  rules:z.array(rule).max(64).default([]),
  first:z.number().int().min(0).max(BOUNDS.parts-1).default(0)
});
export type Rule=z.infer<typeof rule>;
export type Request=z.input<typeof settings>;
export type Binding=Port & {
  declared:string;effective:string;owner?:string;node:number;local:boolean;
};
export type Pair={from:string;to:string;inside:boolean;level:number|null;same:boolean;resolved:boolean};
export type Verdict="pass"|"fail"|"unknown";
export type Copy={part:Item;pair:Pair;limit?:string;verdicts:Verdict[];status:Verdict};
export const verdict=(states:Verdict[]):Verdict=>states.includes("fail")?"fail":states.includes("unknown")?"unknown":"pass";

export function meets(pair:Pair,expect:Rule["expect"]):Verdict{
  const {inside,level,same,resolved}=pair;
  if(!resolved&&expect!=="same"&&expect!=="separate")return "unknown";
  const ok=expect==="inside"?inside:expect==="through"?level!==null:expect==="either"?inside||level!==null:
    expect==="neither"?!inside&&level===null:expect==="no-return"?level===null:expect==="same"?same:!same;
  return ok?"pass":"fail";
}

function portsOf(index:Structure,root:Item,part:Item):Binding[]{
  const s=index.a.scopes.get(part.path)??fail("Choose a system with public ports.");
  if(!s.ports.length)fail("Choose a system with at least one public port.");
  return s.ports.map(port=>{
    const declared=join(s.path,port.binds);
    const owner=index.a.sharing?.members.get(declared)?.owner;
    // A shared material port is routed at the physical stock. Readouts
    // remain local and receive an explicit wire from the ultimate owner.
    const effective=owner&&(port.kind==="inflow"||port.kind==="outflow")?owner:declared;
    const item=boundary(index,effective);
    const node=contains(root,item.id)?item.id-root.id:-1;
    return {...port,declared,effective,owner,node,local:contains(part,item.id)};
  });
}

// Reuse the same reachability row for every name bound to the same
// quantity. No pair counts identity alone as a non-empty walk.
function reader(index:Structure,root:Item,part:Item){
  const ports=portsOf(index,root,part);
  const byName=new Map(ports.map(p=>[p.id,p]));
  const net=mounted(index,root,part);
  const cache=new Map<number,Uint8Array>();
  function find(id:string){return byName.get(id)??fail("Use port IDs from this system.");}
  function cell(from:string,to:string):Pair{
    const a=find(from),b=find(to);
    const same=a.effective===b.effective;
    if(a.node<0||b.node<0)return {from,to,inside:false,level:null,same,resolved:false};
    let row=cache.get(a.node);
    if(!row){row=thresholds(net.graph,a.node);cache.set(a.node,row);}
    const cost=row[b.node+net.graph.size];
    return {from,to,inside:row[b.node]!==never,level:cost===never?null:cost,same,resolved:true};
  }
  return {net,ports,find,cell,cache};
}
export function describe(pair:Pair){
  if(!pair.resolved)return "outside";
  if(pair.inside)return pair.level===null?"internal":"both";
  return pair.level===null?"none":"external";
}

export function inspectPair(net:Network,from:Binding,to:Binding,pair:Pair){
  if(!pair.resolved)return;
  const a=from.node,b=to.node;
  const inner=evidence(net,a,b,false,pair.inside?0:null);
  const outer=evidence(net,a,b,true,pair.level);
  return {inner,outer};
}

function review(read:ReturnType<typeof reader>,from:string,to:string,rules:Rule[]):Copy {
  const pair=read.cell(from,to);
  const verdicts=rules.map(q=>meets(read.cell(q.from,q.to),q.expect));
  return {part:read.net.part,pair,limit:pair.level===null?undefined:read.net.chain[pair.level].path,
    verdicts,status:verdict(verdicts)};
}

// Processing one matrix is bounded by 128 distinct starting ports. For
// other copies compute only the rows needed by the selection and rules.
// Large families are paged. A partial pass cannot certify the family.
export function studyPorts(index:Structure,path:string,input:Request){
  const parsed=settings.safeParse(input);
  if(!parsed.success)fail("Choose a system, port pair and up to 64 checks.");
  const {focus,rules,first}=parsed.data;
  const root=boundary(index,path),part=boundary(index,focus);
  if(!contains(root,part.id))fail("Choose a component within this system.");
  if(new Set(rules.map(q=>[q.from,q.to,q.expect].join("/"))).size!==rules.length)
    fail("Keep each port requirement once.");
  const primary=reader(index,root,part);
  const {ports,cell,find,net}=primary;
  const table=ports.map(a=>ports.map(b=>cell(a.id,b.id)));
  const fromPort=parsed.data.fromPort??ports[0].id;
  const toPort=parsed.data.toPort??fromPort;
  const from=find(fromPort),to=find(toPort);
  const selected=review(primary,fromPort,toPort,rules);
  const trace=inspectPair(net,from,to,selected.pair);
  const family=index.families.get(part.key)!.filter(n=>contains(root,n.id));
  if(first>=family.length)fail("Choose a page inside this component family.");
  const cost=visitCost(index);
  const otherSources=new Set([fromPort,...rules.map(q=>q.from)]).size;
  const base=(primary.cache.size+6)*cost;
  const pageSize=Math.min(32,Math.floor((BOUNDS.studyWork-base)/((otherSources+1)*cost)));
  if(pageSize<1)fail("Narrow the boundary or reduce the distinct source ports.");
  const copies=family.slice(first,first+pageSize).map(n=>n===part?selected:
    review(reader(index,root,n),fromPort,toPort,rules));
  const next=first+copies.length<family.length?first+copies.length:null;
  const complete=!first&&next===null;
  const page=verdict(copies.map(c=>c.status));
  const counts={internal:0,external:0,both:0,none:0,outside:0};
  for(const row of table)for(const value of row)counts[describe(value)]++;
  const summary={
    direction:index.direction,scope:path,focus,definition:part.definition,ports:ports.length,
    quantities:new Set(ports.map(p=>p.effective)).size,redirected:ports.filter(p=>p.declared!==p.effective).length,
    ...counts,from:fromPort,to:toPort,selected:describe(selected.pair),same:selected.pair.same,level:selected.pair.level,
    nearest:selected.limit,insideSteps:trace?.inner.steps.length??0,outsideSteps:trace?.outer.steps.length??0,
    copies:family.length,first,checked:copies.length,complete,nextCopy:next,
    different:copies.filter(c=>describe(c.pair)!==describe(selected.pair)||c.pair.same!==selected.pair.same||c.pair.level!==selected.pair.level).length,
    rules:rules.length,pageStatus:rules.length?page:"unset",
    status:!rules.length?"unset":selected.status==="fail"||page==="fail"?"fail":!complete?"partial":page
  } as const;
  return {index,root,part,ports,table,selected,from,to,trace,net,summary,family,copies,pageSize,
    settings:{focus,fromPort,toPort,rules,first}};
}
export type PortStudy=ReturnType<typeof studyPorts>;
