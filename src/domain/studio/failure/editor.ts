import { assemble, type Assembly } from "../assemble";
import { change, here, isolate } from "../composition";
import { fail, faultSchema, parentOf, type Book, type FailureModel } from "../format";
import { sliceNetwork } from "./network";

export function setFaults(a:Assembly,path:string,value:unknown,local=false) {
  const model=value===null ? undefined : faultSchema.parse(value);
  const working=local && path ? assemble(isolate(a,path)) : a;
  const book=change(working.book,here(working,path).definition.id,d=>{
    if(model) d.faults=model;
    else delete d.faults;
  });
  return assemble(book).book;
}

/** Sets the assumed residual probability, never a physical action. A shared
 * cause is changed throughout the book. A local mitigation must never affect
 * another occurrence of the same reusable component. */
export function applyMitigations(a:Assembly,path:string,keys:string[]):Book {
  if(!keys.length || new Set(keys).size!==keys.length || keys.length>32)
    fail("Choose between one and 32 distinct changes for a single draft.");
  const sources=new Map(sliceNetwork(a,path).sources.map(s=>[s.key,s]));
  const local=new Map<string,Set<string>>(), common=new Set<string>();
  for(const key of keys) {
    const s=sources.get(key);
    if(!s?.event.mitigation) fail("Choose a cause with an available mitigation in this boundary.");
    if(s.event.shared) {common.add(s.event.shared); continue;}
    const location=parentOf(key), ids=local.get(location)??new Set<string>();
    ids.add(s.event.id);
    local.set(location,ids);
  }
  let current=a;
  // Isolate shallow paths first. Recompute occurrence counts after a branch
  // is copied, because each changed ancestor may now be private.
  for(const target of [...local.keys()].sort((x,y)=>x.length-y.length))
    if(target) current=assemble(isolate(current,target));
  const definitions=new Map([...local].map(([scope,ids])=>[here(current,scope).definition.id,ids]));
  const draft=structuredClone(current.book);
  for(const d of draft.definitions) for(const e of d.faults?.events??[]) {
    if(e.shared ? !common.has(e.shared) : !definitions.get(d.id)?.has(e.id)) continue;
    if(!e.mitigation) fail("The mitigation no longer exists.");
    e.probability=e.mitigation.probability;
    delete e.mitigation;
  }
  return assemble(draft).book;
}

export function firstModel(a:Assembly,path:string):FailureModel {
  const s=here(a,path), parent=path ? a.scopes.get(parentOf(path))?.definition.faults : undefined;
  const declared=[...s.children.values()].filter(c=>c.definition.faults);
  const basis=parent?.basis ?? declared[0]?.definition.faults?.basis ?? "One request";
  const inputs=declared.filter(c=>c.definition.faults?.basis===basis).map(c=>c.instance!.id+".failure");
  return {
    basis,top:inputs.length ? "unavailable" : "outage",
    events:[{id:"outage",name:"Local outage",probability:.01}],
    gates:inputs.length ? [{id:"unavailable",name:"Unavailable",threshold:1,inputs:["outage",...inputs]}] : []
  };
}
