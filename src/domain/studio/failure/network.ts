import type { Assembly, Scope } from "../assemble";
import { fail, join, type FailureEvent } from "../format";

export const faultBounds={
  declarations:2048, edges:8192, depth:128, causes:192, work:350000, vertices:24000,
  cutCells:180000, sample:24, portfolios:32768, portfolioVisits:3_000_000
} as const;

type Base={path:string;scope:string;id:string;name:string;note?:string};
export type Basic=Base & {kind:"event"; key:string; event:FailureEvent};
export type Gate=Base & {kind:"gate"; threshold:number; inputs:string[]};
export type Statement=Basic | Gate;
export type Source={key:string; event:FailureEvent; basis:string; locations:string[]};
export type Network={nodes:Map<string,Statement>; roots:Map<string,string>; sources:Map<string,Source>};

/** Compile local failure outputs separately from simulation wires. A reference
 * names a direct child's published outcome. Its internals remain reusable.
 * This also validates unconnected definitions in mounted occurrences. */
export function compileFailures(a: Pick<Assembly,"scopes">): Network | undefined {
  const nodes=new Map<string,Statement>(), roots=new Map<string,string>(), sources=new Map<string,Source>();
  let edges=0;
  function target(s:Scope,id:string,basis:string) {
    const parts=id.split(".");
    if(parts.length===1) return join(s.path,id);
    const child=s.children.get(parts[0]);
    const model=child?.definition.faults;
    if(parts[1]!=="failure" || !child || !model)
      fail("Use a local cause, a gate or a direct subsystem’s failure output. Check "+join(s.path,id)+".");
    if(model.basis!==basis) fail("Use the same mission for "+s.name+" and "+child.name+".");
    return join(child.path,model.top);
  }
  function add(node:Statement) {
    if(nodes.size>=faultBounds.declarations) fail("The assembled failure model is too large.");
    if(nodes.has(node.path)) fail("Duplicate failure reference "+node.path+".");
    nodes.set(node.path,node);
  }
  for(const scope of a.scopes.values()) {
    const path=scope.path, f=scope.definition.faults;
    if(!f) continue;
    const root=join(path,f.top);
    roots.set(path,root);
    for(const event of f.events) {
      const location=join(path,event.id);
      const key=event.shared ? "@"+event.shared : location;
      const m=event.mitigation;
      if(m && m.probability>=event.probability) fail("Use a lower probability for "+m.name+".");
      const source=sources.get(key);
      if(source) {
        const previous=source.event;
        if(source.basis!==f.basis || previous.probability!==event.probability ||
           previous.mitigation?.cost!==m?.cost || previous.mitigation?.probability!==m?.probability ||
           previous.mitigation?.name!==m?.name)
          fail("The shared cause "+key+" must have one mission, probability and mitigation.");
        source.locations.push(location);
      } else sources.set(key,{key,basis:f.basis,event,locations:[location]});
      add({kind:"event",path:location,scope:path,id:event.id,key,name:event.name,note:event.note,event});
    }
    for(const gate of f.gates) {
      edges+=gate.inputs.length;
      if(edges>faultBounds.edges) fail("Reduce the number of failure dependencies.");
      if(gate.threshold>gate.inputs.length) fail("Threshold exceeds the inputs to "+gate.name+".");
      const inputs=gate.inputs.map(k=>target(scope,k,f.basis));
      if(new Set(inputs).size!==inputs.length) fail("Choose each input to "+gate.name+" once.");
      add({kind:"gate",path:join(path,gate.id),scope:path,id:gate.id,name:gate.name,note:gate.note,
        threshold:gate.threshold,inputs});
    }
    if(!nodes.has(root)) fail("Choose a local failure outcome for "+scope.name+".");
  }
  if(!roots.size) return;
  const depth=new Map<string,number>(), active=new Set<string>();
  function visit(id:string):number {
    const prior=depth.get(id);
    if(prior) return prior;
    if(active.has(id)) fail("Circular failure dependency at "+id+".");
    if(active.size>=faultBounds.depth) fail("Reduce the depth of the failure model.");
    const node=nodes.get(id) ?? fail("Unknown failure input "+id+".");
    active.add(id);
    const height=node.kind==="event"?1:1+Math.max(...node.inputs.map(visit));
    if(height>faultBounds.depth) fail("Reduce the depth of the failure model.");
    active.delete(id);
    depth.set(id,height);
    return height;
  }
  for(const id of nodes.keys()) visit(id);
  return {nodes,roots,sources};
}

/** Deterministic left-to-right postorder doubles as a variable ordering.
 * Distinct child outputs can share causes. Never deduplicate votes here. */
export function sliceNetwork(a:Assembly,path:string) {
  const scope=a.scopes.get(path) ?? fail("Unknown subsystem.");
  const f=scope.definition.faults, network=a.faults;
  if(!f || !network) fail("Define a failure outcome for "+scope.name+" first.");
  const root=network.roots.get(path)!;
  const sources=new Map<string,Source>(), nodes=new Map<string,Statement>();
  function include(id:string) {
    if(nodes.has(id)) return;
    const v=network!.nodes.get(id)!;
    if(v.kind==="gate") v.inputs.forEach(include);
    else if(!sources.has(v.key)) sources.set(v.key,network!.sources.get(v.key)!);
    nodes.set(id,v);
  }
  include(root);
  if(sources.size>faultBounds.causes) fail("Study one subsystem at a time. Maximum distinct causes is "+faultBounds.causes+".");
  const included=new Set([...nodes.values()].map(v=>v.scope));
  const omitted:string[]=[];
  for(const s of included) for(const c of a.scopes.get(s)!.children.values()) if(!included.has(c.path)) omitted.push(c.path);
  const dormant=[...network.nodes.values()].filter(n=>included.has(n.scope) && !nodes.has(n.path)).map(n=>n.path);
  return {root,basis:f.basis,limit:f.limit,nodes,sources:[...sources.values()],included:[...included],omitted,dormant};
}
