import { assemble, type Assembly, type Scope } from "../assemble";
import { freeName, prune, sameContent, sourceOf } from "../composition";
import { unitOf } from "../evaluate";
import { fail, familySchema, within, type Book, type Definition, type Family, type Variant } from "../format";
import { analyzeFailure } from "../failure/risk";
import type { Architecture, Proposal } from "./space";

/** Keep the alternative library on the source revision. A materialized
 * design contains only the systems that are actually installed. */
export function sealComponent(book:Book):Book {
  const copy=structuredClone(book);
  delete copy.scenarios;
  delete copy.family;
  return copy;
}
export function setLibrary(a:Assembly,input:unknown) {
  const book=structuredClone(a.book);
  if(input===null) delete book.family;
  else book.family=familySchema.parse(input);
  return assemble(book).book;
}

function requirements(a:Assembly) {
  const protocols=[...a.scopes.values()].flatMap(s=>
    s.definition.protocol ? [{path:s.path,control:s.definition.protocol}]:[]);
  const measures=a.goals.map(g=>({scope:g.scope,path:g.path,name:g.name,min:g.min,max:g.max,
    reading:g.reading,from:g.from,until:g.until,unit:unitOf(a,g.variable)}));
  return {measures,protocols,...(a.timing ? {timing:a.timing.map(({path,contract})=>[path,contract])}:{}),pools:a.book.pools,basis:a.root.definition.faults?.basis,limit:a.root.definition.faults?.limit};
}

/** Compile all replacements at once. Rebuilding only changed ancestors
 * matters when many slots use the same original definition. A shared
 * ancestor gets two definitions only when its children actually differ. */
export function buildCompiler(a:Assembly) {
  const family=a.book.family??fail("Add an implementation library first.");
  const models=new Map(family.variants.map(v=>[v.id,assemble(v.model)]));
  const trusted=requirements(a);
  const pools=new Map(a.book.pools?.map(p=>[p.id,p]));
  function verifyPool(v:Variant) {
    for(const p of v.model.pools??[]) if(!sameContent(p,pools.get(p.id)))
      fail("Match the declared resource "+p.id+" in "+v.id+" with the host.");
  }
  family.variants.forEach(verifyPool);
  const plain={...a.book};
  delete plain.family;
  function compile(choices:number[]) {
    if(choices.length!==family.slots.length) fail("The positions in the design library changed.");
    const replacements=new Map<string,Scope>();
    choices.forEach((k,i)=>{
      const {path,options}=family.slots[i];
      if(k!==0) {
        const model=models.get(options[k-1]);
        if(!model) fail("No matching implementation at "+path+".");
        replacements.set(path,model.root);
      }
    });
    if(!replacements.size) return a;
    const defs=new Map(plain.definitions.map(d=>[d.id,d]));
    const interned=new Map<string,string>();
    // Use reference identity only inside one compiled implementation.
    // Identical names in different libraries can refer to different parts.
    const local=new Map<Definition,string>();
    function visit(position:Scope,original=true):string {
      const replacement=original && replacements.get(position.path);
      if(replacement) return visit(replacement,false);
      const source=position.definition;
      if(!original && local.has(source)) return local.get(source)!;
      let changed=false;
      const parts=source.parts.map(p=>{
        if(p.kind!=="system") return p;
        const ref=visit(position.children.get(p.id)!,original);
        if(ref===p.ref) return p;
        changed=true;
        return {...p,ref};
      });
      if(original && !changed) return source.id;
      const def={...source,parts};
      const old=defs.get(source.id);
      if(original && !position.path) {defs.set(source.id,def);return source.id;}
      // If we just rewired this exact definition, at least one child
      // reference differs. A colliding name from another library still
      // requires the full content comparison.
      const key=sourceOf(def);
      if(source.id!==plain.root && old && !(old===source && changed) && sourceOf(old)===key) return source.id;
      const known=interned.get(key);
      if(known) return known;
      const id=old ? freeName(source.id,defs.keys()) : source.id;
      defs.set(id,{...def,id});
      interned.set(key,id);
      if(!original) local.set(source,id);
      return id;
    }
    visit(a.root);
    const result=assemble(prune({...plain,definitions:[...defs.values()]}));
    if(!sameContent(requirements(result),trusted))
      fail("A replacement changes the measurement contract, state protocol or limits. Keep the same requirements.");
    return result;
  }
  return compile;
}

export function configured(a:Assembly,architecture:Architecture) {
  return buildCompiler(a)(architecture.choices);
}

export function checkConditions(family:Family,conditions:Record<string,number>[]) {
  for(const entry of conditions) for(const variable of Object.keys(entry))
    if(family.slots.some(slot=>within(variable,slot.path)))
      fail("Keep operating conditions outside replaceable systems. Check "+variable+".");
}

export function prepareSearch(a:Assembly,conditions:Record<string,number>[]) {
  const family=a.book.family??fail("Add an implementation library first.");
  const compile=buildCompiler(a);
  checkConditions(family,conditions);
  // A slot's work is additive because positions do not overlap and
  // replacements preserve the interface to the surrounding graph.
  let work=a.work;
  const values=family.slots.map(()=>0);
  for(const [index,slot] of family.slots.entries()) {
    let largest=0;
    for(let i=1;i<=slot.options.length;i++) {
      values[index]=i;
      try {
        const next=compile(values);
        largest=Math.max(largest,next.work-a.work);
      } catch(e) {fail(slot.path+" with "+slot.options[i-1]+" · "+(e instanceof Error?e.message:"Check this alternative."));}
    }
    values[index]=0;
    work+=largest;
  }
  return {compile,work,family};
}

export function describePlacement(family:Family,v:number[]) {
  return family.slots.flatMap((s,i)=>v[i]?[{path:s.path,implementation:s.options[v[i]-1]}]:[]);
}

export function observeArchitecture(model:Assembly,p:Proposal):Architecture {
  if(!model.root.definition.faults) return {...p,instances:model.scopes.size};
  const r=analyzeFailure(model,"",{limit:1});
  if(r.facts.omitted.length) fail("Review failure coverage before comparing designs. Missing "+r.facts.omitted[0]+".");
  return {...p,instances:model.scopes.size,risk:r.risk,shared:r.causes.filter(x=>x.uses.length>1).length,checks:r.causes.length};
}
