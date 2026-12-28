import { parseUnit } from "@/domain/dynamics/units";
import { assemble, type Assembly, type Scope } from "../assemble";
import { freeName, prune } from "../composition";
import { BOUNDS, fail, join, leaf, parentOf, type Definition } from "../format";

export type Branch = {path:string; children:Branch[]; count:bigint};
export type Arrangement = {active:string[];idle:string[]};

/** A configuration either retains one entire connected pool at this node
 * or separates it into the product of configurations of its children.
 * Follow installed paths, even when all children use one definition. */
export function storageTree(a:Assembly,stock:string):Branch {
  const root=a.sharing?.byOwner.get(stock);
  if(!root)fail("Select the path of a shared physical stock.");
  const part=a.variables.get(stock)?.part;
  if(part?.kind!=="stock"||!part.unit||!parseUnit(part.unit)?.size)
    fail("Use a named quantity for storage comparisons.");
  const down=new Map<string,string[]>();
  for(const m of root){
    const children=down.get(m.via)??[];
    children.push(m.path);
    down.set(m.via,children);
  }
  function visit(path:string):Branch{
    const children=(down.get(path)??[]).slice().sort().map(visit);
    const split=children.length?children.reduce((k,c)=>k*c.count,BigInt(1)):BigInt(0);
    return {path,children,count:BigInt(1)+split};
  }
  return visit(stock);
}

export function ordinal(n:string|number){
  if(typeof n==="number"&&!Number.isSafeInteger(n)||! /^(0|[1-9][0-9]{0,510})$/.test(String(n)))
    fail("Use a nonnegative, exact arrangement index.");
  return BigInt(n);
}

export function arrangement(root:Branch,n:bigint):Arrangement {
  if(n<BigInt(0)||n>=root.count)fail("Choose an arrangement inside the reported range.");
  const active:string[]=[],idle:string[]=[];
  function visit(node:Branch,rank:bigint){
    if(rank===BigInt(0)){active.push(node.path);return;}
    idle.push(node.path);
    let i=rank-BigInt(1);
    for(const child of node.children){
      visit(child,i%child.count);
      i/=child.count;
    }
  }
  visit(root,n);
  return {active,idle};
}

function rejectLiveTies(a:Assembly,idle:Set<string>){
  // The raw endpoints are required here. A withdrawal by a connected
  // child is scoped to that child again once its physical tie is removed.
  for(const s of a.scopes.values())for(const w of s.wires){
    if(idle.has(w.source)||!w.initial&&idle.has(w.target)){
      const key=idle.has(w.source)?w.source:w.target;
      fail("Cannot park "+key+" while "+w.source+" → "+w.target+" is directly connected. Separate the inputs and loads explicitly.");
    }
  }
}

/** Derive an ordinary reusable book. Idle junctions have zero starting
 * inventory. Keep their ports and tests, so an idle sensor can still fail.
 * Intern equal changes for replicated districts to avoid definition blowup. */
export function splitBook(a:Assembly,plan:Arrangement){
  if(!plan.idle.length)return a;
  const idle=new Set(plan.idle);
  rejectLiveTies(a,idle);
  const book=structuredClone(a.book);
  const used=new Set(book.definitions.map(d=>d.id));
  const cached=new Map<string,string>();
  const byScope=new Map<string,Set<string>>();
  for(const path of idle){
    const parent=parentOf(path), row=byScope.get(parent)??new Set<string>();
    row.add(leaf(path));byScope.set(parent,row);
  }
  function visit(s:Scope):string{
    const refs=new Map<string,string>();
    for(const [key,child] of s.children){
      const ref=visit(child);
      if(ref!==child.definition.id)refs.set(key,ref);
    }
    const retire=byScope.get(s.path);
    const before=s.definition;
    if(!refs.size&&!retire)return before.id;
    const signature=JSON.stringify([before.id,[...refs],retire?[...retire].sort():[]]);
    const hit=cached.get(signature);
    if(hit)return hit;
    const updated:Definition=structuredClone(before);
    if(retire){
      for(const id of retire){
        if(!updated.sharedStocks?.some(g=>g.stock===id))fail("The requested stock is no longer shared.");
        const part=updated.parts.find(p=>p.id===id);
        if(part?.kind!=="stock")fail("Select an installed storage junction.");
        part.initial="0";
      }
      updated.sharedStocks=updated.sharedStocks?.filter(g=>!retire.has(g.stock));
      if(!updated.sharedStocks?.length)delete updated.sharedStocks;
    }
    for(const p of updated.parts)if(p.kind==="system"&&refs.has(p.id))p.ref=refs.get(p.id)!;
    if(!s.path)book.definitions[book.definitions.findIndex(d=>d.id===before.id)]=updated;
    else{
      updated.id=freeName(before.id,used);used.add(updated.id);
      book.definitions.push(updated);
    }
    cached.set(signature,updated.id);
    return updated.id;
  }
  visit(a.root);
  // Drop unused originals after all references have been decided.
  const next=prune(book);
  if(next.definitions.length>BOUNDS.definitions)fail("The separated design exceeds the definition budget.");
  return assemble(next);
}

export function derive(a:Assembly,stock:string,index:string|number){
  const plan=arrangement(storageTree(a,stock),ordinal(index));
  return {plan,candidate:splitBook(a,plan)};
}
