import { flatten } from "@/domain/dynamics/flatten";
import { parse, print, references, renameVars } from "@/domain/dynamics/expr";
import { parseUnit, sameUnit } from "@/domain/dynamics/units";
import type { GraphEdge, GraphNode } from "@/domain/dynamics/types";
import type { Assembly, Scope, Wire } from "../assemble";
import { BOUNDS, fail, join, parentOf, type Part } from "../format";

export type StockHandle={
  scope:string; inlet:string; outlet:string; path:string; name:string;
  unit?:string; fallback:string; nonNegative:boolean;
};
export type Binding=StockHandle&{via:string;owner:string};
export type Sharing={members:Map<string,Binding>;byOwner:Map<string,Binding[]>};

type Stock=Extract<Part,{kind:"stock"}>;
function stock(a:Assembly,path:string):Stock{
  const part=a.variables.get(path)?.part;
  if(part?.kind!=="stock")fail("Select a stock at "+path+".");
  return part;
}

/** A public two-way material interface is required. A readout, one-way
 * receiver or a guessed path through a private child is insufficient. */
export function handles(a:Assembly,scope:Scope){
  const options:StockHandle[]=[];
  for(const [id,child] of scope.children){
    const seen=new Set<string>();
    for(const port of child.ports){
      if(port.kind!=="inflow"||seen.has(port.binds))continue;
      const exit=child.ports.find(p=>p.kind==="outflow"&&p.binds===port.binds);
      if(!exit)continue;
      seen.add(port.binds);
      const path=join(child.path,port.binds);
      const part=a.variables.get(path)?.part;
      const prior=a.sharing?.members.get(path);
      if(prior){
        options.push({scope:scope.path,inlet:join(id,port.id),outlet:join(id,exit.id),path,
          name:prior.name,unit:prior.unit,fallback:prior.fallback,nonNegative:prior.nonNegative});
      }else if(part?.kind==="stock")options.push({
        scope:scope.path,inlet:join(id,port.id),outlet:join(id,exit.id),path,
        name:part.name,unit:part.unit,fallback:part.initial,nonNegative:!!part.nonNegative
      });
    }
  }
  return options;
}
export function compatible(owner:Stock,member:StockHandle){
  const a=owner.unit&&parseUnit(owner.unit),b=member.unit&&parseUnit(member.unit);
  return !!(a&&b&&a.size&&b.size&&sameUnit(a,b))&&(!member.nonNegative||!!owner.nonNegative);
}
const actual=(m:Map<string,Binding>,path:string)=>m.get(path)?.owner??path;

/** Compile an installation as a quotient of stock identities. A shared
 * child reads through a zero-delay signal. Only the ultimate parent holds
 * state. The original reusable definitions stay intact in a.book. */
export function shareStocks(a:Assembly){
  const members=new Map<string,Binding>(),byOwner=new Map<string,Binding[]>();
  for(const scope of a.scopes.values()){
    if(!scope.definition.sharedStocks?.length)continue;
    const visible=new Map(handles(a,scope).map(h=>[h.inlet,h]));
    const owners=new Set<string>();
    for(const group of scope.definition.sharedStocks){
      const via=join(scope.path,group.stock);
      if(owners.has(via))fail("Combine all the ports for "+via+" into one shared stock.");
      owners.add(via);
      const owner=stock(a,via);
      for(const inlet of group.members){
        const member=visible.get(inlet);
        if(!member)fail(inlet+" needs a child inlet and an outlet bound to the same stock. Choose the first inlet for that stock.");
        if(members.has(member.path))fail(member.path+" already has an owner. Each stock can join once.");
        if(!compatible(owner,member))fail("Match the declared units using a named quantity and preserve the nonnegative requirement at "+member.path+".");
        members.set(member.path,{...member,via,owner:via});
      }
    }
  }
  if(!members.size)return;
  for(const info of members.values()){
    // Every step moves strictly up the containment tree.
    while(members.has(info.owner))info.owner=members.get(info.owner)!.via;
    const list=byOwner.get(info.owner)??[];
    list.push(info);byOwner.set(info.owner,list);
  }
  if(a.wires.length+members.size>BOUNDS.links)fail("The shared installation exceeds the connection budget.");
  const flat=flatten(a.root.graph);
  if(flat.blackBoxes.length||flat.problems.length)fail(flat.problems[0]?.message??"Resolve all component ports before sharing.");
  const nodes:GraphNode[]=flat.graph.nodes.map(n=>{
    if(n.kind!=="stock")return n;
    const owner=members.get(n.id)?.owner;
    if(owner){
      const v=a.variables.get(n.id)!;
      v.part={id:v.part.id,kind:"auxiliary",name:v.part.name,unit:n.unit,equation:owner,note:v.part.note};
      return {...v.part,id:n.id,name:n.name};
    }
    // Initial conditions on other stocks may read a member. Read the
    // canonical opening, even when the child default is quite different.
    const expr=parse(n.initial);
    if(![...references(expr)].some(p=>members.has(p)))return n;
    return {...n,initial:print(renameVars(expr,id=>actual(members,id)))};
  });
  const edges:GraphEdge[]=flat.graph.edges.map(edge=>edge.kind==="material"
    ?{...edge,from:actual(members,edge.from),to:actual(members,edge.to)}:edge);
  const wires:Wire[]=[];
  for(const w of a.wires){
    if(w.initial&&members.has(w.target))continue;
    const source=w.initial||w.kind==="material"?actual(members,w.source):w.source;
    const target=w.kind==="material"?actual(members,w.target):w.target;
    // Preserve the child's interface in local projections. Higher views,
    // impact paths and the numerical ledger see the owning stock.
    if(source===w.source&&target===w.target)wires.push(w);
    else wires.push({...w,source,target,local:{source:w.source,target:w.target}});
  }
  let i=0;
  for(const m of members.values()){
    const id="shared"+(++i);
    edges.push({id,kind:"information",from:m.owner,to:m.path,polarity:"+"});
    wires.push({id,kind:"information",implicit:true,source:m.owner,target:m.path,
      from:m.owner,to:m.path,scope:parentOf(m.owner),label:"Shared stock",polarity:"+",shared:true,
      local:{source:m.via,target:m.path}});
  }
  a.sharing={members,byOwner};
  a.wires=wires;
  a.root.graph={...flat.graph,nodes,edges};
  a.work+=(1+Math.round((a.book.time.stop-a.book.time.start)/a.book.time.dt))*members.size;
}
