import {z} from "zod";
import {parseUnit,sameUnit} from "@/domain/dynamics/units";
import {type Assembly,assemble,control} from "../assemble";
import {address,fail,join,type Book} from "../format";
import {here,isolate} from "../composition";
import {space,MAX_PORTS} from "./space";

const slot=z.number().int().min(0).max(MAX_PORTS-1);
const paths=z.array(address).min(1).max(MAX_PORTS);
const mask=z.array(z.tuple([slot,slot])).max(MAX_PORTS**2);
const settings=z.record(address,z.number().finite()).refine(v=>{
  const n=Object.keys(v).length;
  return n>0&&n<=16;
},"Change between one and sixteen settings per load.");

export const requestSchema=z.strictObject({
  scope:z.union([z.literal(""),address]).default(""),
  sources:paths,targets:paths,
  broadcast:z.array(slot).max(MAX_PORTS).default([]),
  lock:mask.default([]),exclude:mask.default([]),
  loads:z.array(settings).max(5).default([]),
  objective:z.strictObject({reading:z.number().int().min(0),direction:z.enum(["min","max"])}).optional(),
  start:z.number().int().min(0).max(MAX_PORTS**MAX_PORTS-1).optional(),
  limit:z.number().int().min(1).max(128).default(48)
});
export type Request=z.output<typeof requestSchema>;
export type Port={name:string;path:string;address:string;unit:string;owner:string;blocked?:string};
export type Ports={sources:Port[];targets:Port[]};

export function ports(a:Assembly,scope:string):Ports{
  const hereAt=here(a,scope);
  const result:Ports={sources:[],targets:[]};
  const driven=new Set(a.wires.filter(w=>w.kind!=="material"&&w.to.includes(".")).map(w=>w.target));
  const set=new Set<string>();
  for(const s of a.scopes.values()){
    for(const address of Object.keys(s.instance?.settings??{}))set.add(join(s.path,address));
  }
  // Preserve public sockets on the enclosing boundary, including aliases.
  const exposed=new Set(hereAt.ports.filter(p=>p.kind==="info_in").map(p=>join(scope,p.binds)));
  for(const [id,child] of hereAt.children)for(const p of child.ports){
    if(p.kind!=="info_in"&&p.kind!=="info_out")continue;
    const address=join(child.path,p.binds),target=p.kind==="info_in";
    const local=a.variables.get(address)?.part;
    const unit=p.unit?.trim()??"";
    const blocked=!unit||!parseUnit(unit)?"Declare a unit":
      target&&exposed.has(address)?"Exposed to parent":
      target&&driven.has(address)?"Connected":
      target&&set.has(address)?"Instance setting":
      target&&(local?.kind!=="constant"||!a.controls.has(address))?"Internal equation":undefined;
    result[target?"targets":"sources"].push({path:join(id,p.id),name:p.name,owner:child.name,
      unit,address,...(blocked?{blocked}:{})});
  }
  return result;
}

export function defaults(a:Assembly,scope=""):Request{
  const p=ports(a,scope);
  const free=(list:Port[])=>{
    const seen=new Set<string>();
    const paths:string[]=[];
    for(const r of list)if(!r.blocked&&!seen.has(r.address)){
      paths.push(r.path);seen.add(r.address);
    }
    return paths;
  };
  return {scope,sources:free(p.sources),targets:free(p.targets),
    broadcast:[],lock:[],exclude:[],loads:[],limit:48};
}

function selected(names:string[],all:Port[],kind:string){
  const options=new Map(all.map(x=>[x.path,x]));
  const picked=names.map(path=>{
    const port=options.get(path)??fail("Unknown "+kind+" port "+path+".");
    if(port.blocked)fail(path+" · "+port.blocked+".");
    return port;
  });
  if(new Set(picked.map(v=>v.address)).size!==picked.length)
    fail("Choose a single "+kind+" port for each internal value. Check repeated ports and aliases.");
  return picked;
}

export type Constraint="unit"|"fixed"|"excluded"|null;
const distinct=<T,>(items:T[])=>new Set(items).size===items.length;

export function prepare(a:Assembly,raw:unknown){
  const parsed=requestSchema.safeParse(raw);
  if(!parsed.success)fail("Choose 1–12 distinct outputs and 1–12 open inputs. Check load settings, indices and search limit.");
  const request=parsed.data;
  const {scope,lock,exclude,broadcast,loads,objective}=request;
  const choices=ports(a,scope);
  const sources=selected(request.sources,choices.sources,"output");
  const targets=selected(request.targets,choices.targets,"input");
  if(!distinct(broadcast)||broadcast.some(s=>s>=sources.length))fail("Check the broadcast output indices.");
  if(!distinct(lock.map(([i])=>i)))fail("Only one locked output per input.");
  if(!distinct(exclude.map(([i,j])=>i+"."+j)))fail("Remove repeated exclusions.");
  for(const [i,j]of [...lock,...exclude])if(i>=targets.length||j>=sources.length)
    fail("Check the input and output indices.");
  const fixed=new Map(lock);
  const forbidden=new Set(exclude.map(([i,j])=>i+"."+j));
  const constraints:Constraint[][]=targets.map((t,i)=>sources.map((s,j)=>{
    const incompatible=!sameUnit(parseUnit(t.unit)!,parseUnit(s.unit)!);
    const blocked=forbidden.has(i+"."+j);
    if(fixed.get(i)===j&&(incompatible||blocked))fail("Check the lock for "+t.path+".");
    return incompatible?"unit":blocked?"excluded":fixed.has(i)&&fixed.get(i)!==j?"fixed":null;
  }));
  const matches=space(constraints.map(row=>row.map(x=>!x)),sources.map((_,j)=>broadcast.includes(j)));
  if(objective&&!a.goals[objective.reading])fail("Choose a measurement from the original system.");
  for(const values of loads){
    control(a,values);
    if(targets.some(t=>Object.hasOwn(values,t.address)))fail("Load cases cannot override a selected input.");
  }
  // Clone the containment path once. Every candidate starts with this
  // identical base, even when the parent definition is used hundreds of times.
  const plain=isolate(a,scope);
  function locate(book:Book){
    const defs=new Map(book.definitions.map(d=>[d.id,d]));
    let target=defs.get(book.root)!;
    if(scope)for(const id of scope.split(".")){
      const mount=target.parts.find(p=>p.id===id);
      if(mount?.kind!=="system")fail("A component changed during synthesis.");
      target=defs.get(mount.ref)!;
    }
    return target;
  }
  function build(rank:number){
    const assignment=matches.layout(rank);
    const candidate=structuredClone(plain);
    const target=locate(candidate);
    for(const [i,j]of assignment.entries())
      target.links.push({from:sources[j].path,to:targets[i].path,kind:"information"});
    // Re-run whole-book validation. A legal matching may still create
    // an algebraic loop, invalidate an override or exhaust a schema limit.
    return assemble(candidate);
  }
  return {a,request,sources,targets,constraints,matches,build};
}
export type Prepared=ReturnType<typeof prepare>;
