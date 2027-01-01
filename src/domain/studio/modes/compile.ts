import {assemble,control,type Assembly,type Scope} from "../assemble";
import {freeName,isolate} from "../composition";
import {unitOf,type Settings} from "../evaluate";
import {BOUNDS,fail,join,unprefix,within,type Book,type Definition,type Modes} from "../format";
import {prepare} from "../wiring/compile";
import {available,type Plan} from "../wiring/contingency";
import type {Proof} from "../wiring/record";

export type Installation={path:string;name:string;definition:string;spec:Modes};
const limit=32;

/** Validate each occurrence against its installed context. A well-formed
 * declaration may still have lost a socket or acquired a parent override. */
export function resolve(a:Assembly){
  const installed:Installation[]=[];
  const owners=new Set<string>();
  for(const {path,name,definition:d} of a.scopes.values()){
    const m=d.modes;
    if(!m)continue;
    if(installed.length===limit)fail("Study up to 32 installed mode sets at a time.");
    const {sources,targets,broadcast,lock,exclude,basis,signals,cases}=m;
    const {matches,targets:inputs}=prepare(a,{scope:path,sources,targets,broadcast,lock,exclude});
    const take=(key:string)=>{
      if(owners.has(key))fail("More than one declaration sets "+key+".");
      owners.add(key);
    };
    for(const input of inputs)take(input.address);
    for(const [i,b] of basis.entries()){
      const key=join(path,b.path);
      take(key);
      if(!a.controls.has(key)||unitOf(a,key)!==b.unit)fail("Check the installed setting and units at "+key+".");
      if(a.controls.get(key)!==cases[0].values[i])fail("Nominal setting changed at "+key+". Review this occurrence.");
    }
    if(new Set(signals.map(s=>s.index)).size!==signals.length||signals.some(s=>s.index>=basis.length))
      fail("Select each startup reading once from this component.");
    for(const [i,c] of cases.entries()){
      if(c.values.length!==basis.length||matches.rank(c.assignment)!==c.rank)
        fail("The stored connections or settings changed in "+(path||name)+".");
      if(signals.some(({index,tolerance})=>!Number.isFinite(Math.abs(c.values[index])+tolerance)))
        fail("Check the reading error at "+(path||name)+".");
      for(const other of cases.slice(0,i)){
        if(c.rank===other.rank)continue;
        if(!signals.some(({index:k,tolerance:t})=>c.values[k]+t<other.values[k]-t||other.values[k]+t<c.values[k]-t))
          fail("The same reading could request two layouts in "+(path||name)+".");
      }
    }
    installed.push({path,name,definition:d.id,spec:m});
  }
  return installed;
}

export function modify(a:Assembly,path:string,spec?:Modes):Book{
  const book=isolate(a,path);
  const what=new Map(book.definitions.map(d=>[d.id,d]));
  let d=what.get(book.root)!;
  if(path)for(const id of path.split(".")){
    const part=d.parts.find(v=>v.id===id);
    if(part?.kind!=="system")fail("Select an installed subsystem.");
    d=what.get(part.ref)!;
  }
  if(spec){
    if(d.modes)fail("Remove this occurrence’s previous mode set before replacing it.");
    d.modes=spec;
  }else{
    if(!d.modes)fail("Select an occurrence with a mode set.");
    delete d.modes;
  }
  const next=assemble(book);
  if(spec)resolve(next);
  return next.book;
}

/** Persist the rule as model data, without changing the active links. */
export function record(a:Assembly,p:Proof,x:Plan){
  const {scope,sources,targets,broadcast,lock,exclude,loads}=p.request;
  const {chosen}=x.result;
  if(!chosen||!p.summary.complete||loads.length<1)fail("Use a feasible, complete study with at least two load cases.");
  const paths=available(p.request);
  if(paths.some(k=>!within(k,scope)))fail("Store only loads inside the selected occurrence.");
  const basis=paths.map(k=>({path:unprefix(k,scope),unit:unitOf(a,k)}));
  const signals=chosen.inputs.map(i=>{
    const s=x.signals[i];
    return {index:paths.indexOf(s.path),cost:s.cost,tolerance:s.tolerance};
  });
  const assignments=new Map(p.candidates.map(c=>[c.rank,c.assignment]));
  const cases=[{},...loads].map((load:Settings,i)=>{
    const rank=chosen.ranks[i];
    const values=paths.map(k=>load[k]??a.controls.get(k)!);
    return {values,rank,assignment:assignments.get(rank)??fail("A selected response was not tested.")};
  });
  const spec:Modes={format:"fabric1.modes.v1",sources,targets,broadcast,lock,exclude,basis,signals,cases};
  return modify(a,scope,spec);
}

/** Compile the containment tree bottom up. Identical variants of each
 * source definition share a copy. Distinct nested choices split the
 * ancestor definitions too, without changing unrelated occurrences. */
export function install(a:Assembly,installed:Installation[],cases:number[]){
  if(!installed.length||installed.length!==cases.length)fail("Choose a load case at each installed component.");
  const selections=new Map<string,number>();
  const settings:Settings={};
  for(const [i,{path,spec}] of installed.entries()){
    const n=cases[i],row=spec.cases[n];
    if(!Number.isSafeInteger(n)||!row)fail("Choose a case from the stored list.");
    selections.set(path,n);
    spec.basis.forEach((b,k)=>{settings[join(path,b.path)]=row.values[k];});
  }
  const defs=new Map(a.book.definitions.map(d=>[d.id,d]));
  const used=new Set<string>();
  const variants=new Map<string,string>();
  function visit(s:Scope):string{
    const d=s.definition;
    const children=Array.from(s.children,([key,child])=>[key,visit(child)] as const);
    const row=d.modes?.cases[selections.get(s.path)!];
    if(d.modes&&!row)fail("Every installation needs a selected mode.");
    const fingerprint=JSON.stringify([d.id,row?.rank,children]);
    const found=variants.get(fingerprint);
    if(found)return found;
    const id=used.has(d.id)?freeName(d.id,defs.keys()):d.id;
    used.add(d.id);
    if(id!==d.id&&defs.size>=BOUNDS.definitions)fail("Too many distinct definitions after choosing layouts.");
    const refs=new Map(children);
    const next:Definition={...d,id,parts:d.parts.map(part=>part.kind==="system"?{...part,ref:refs.get(part.id)!}:part)};
    const spec=d.modes;
    if(spec&&row){
      delete next.modes;
      next.links=[...next.links,...row.assignment.map((j,i)=>({kind:"information" as const,from:spec.sources[j],to:spec.targets[i]}))];
    }
    defs.set(id,next);
    variants.set(fingerprint,id);
    return id;
  }
  const root=visit(a.root);
  const system=assemble({...a.book,root,definitions:Array.from(defs.values())});
  control(system,settings);
  return {system,settings};
}
