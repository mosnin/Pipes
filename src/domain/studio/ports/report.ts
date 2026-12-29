import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {PORT_KINDS} from "@/domain/dynamics/types";
import type {Assembly} from "../assemble";
import {fail,identifier} from "../format";
import {releaseId} from "../release";
import {indexStructure,type Direction} from "../structure/tree";
import {describe,rootPath,rule,settings,studyPorts,type Copy,type Pair,type PortStudy,type Request} from "./study";

export const ruleFormat="fabric1.port-rules.v1";
export const reviewFormat="fabric1.port-review.v1";
export const maxFile=2*1024*1024;
const direction=z.enum(["influence","wiring"]);
const contract=z.strictObject({
  format:z.literal(ruleFormat),direction,
  signature:z.array(z.strictObject({id:identifier,kind:z.enum(PORT_KINDS),unit:z.string().max(80).nullable()})).min(1).max(128),
  rules:z.array(rule).min(1).max(64),
  external_action_authorized:z.literal(false)
});
const review=z.strictObject({ports:settings,direction});
const query=z.strictObject({
  ports:settings,direction:direction.optional(),contract:contract.optional(),
  expected:z.string().regex(/^fs_[0-9a-f]{64}$/).optional(),
  expectedStudy:z.string().regex(/^pc_[0-9a-f]{64}$/).optional(),
  section:z.enum(["summary","bindings","pairs","copies","exceptions","checks","inside","outside","levels","contract","local-cut","host-cut"]).default("summary")
});

function pins(v:PortStudy){
  return v.ports.map(({id,kind,unit})=>({id,kind,unit:unit??null})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
export function exportRules(v:PortStudy){
  if(!v.settings.rules.length)fail("Add at least one requirement before saving rules.");
  return {format:ruleFormat,direction:v.index.direction,signature:pins(v),rules:v.settings.rules,
    external_action_authorized:false} as const;
}
function run(a:Assembly,path:string,ports:Request,orientation?:Direction,reuse?:z.output<typeof contract>){
  if(reuse){
    if(ports.rules?.length)fail("Choose saved rules or inline checks.");
    if(orientation&&orientation!==reuse.direction)fail("Use the link direction recorded with the rules.");
  }
  const index=indexStructure(a,orientation??reuse?.direction??"influence");
  const v=studyPorts(index,path,{...ports,rules:reuse?.rules??ports.rules});
  if(reuse&&canonicalJson(pins(v))!==canonicalJson(reuse.signature))
    fail("Port IDs, kinds and units must match the saved interface.");
  return v;
}

function copy(c:Copy){
  return {path:c.part.path,relation:describe(c.pair),same:c.pair.same,level:c.pair.level,nearest:c.limit,
    status:c.verdicts.length?c.status:"unset",verdicts:c.verdicts};
}
function detail(x:PortStudy){
  // The row and column order is the installed interface order. Avoid
  // repeating long binding paths in a 128 by 128 matrix or a cyclic walk.
  const evidence=(t:NonNullable<PortStudy["trace"]>["outer"])=>({
    limit:t.limit,seen:t.seen,nearer:t.nearer,excursions:t.excursions,
    wires:t.steps.map(e=>[e.rank,e.phase]),barrier:t.barrier
  });
  const pair=(q:Pair)=>[q.resolved,q.same,q.inside,q.level];
  return {summary:x.summary,
    bindings:x.ports.map(({id,kind,unit,declared,effective,owner})=>({id,kind,unit,declared,effective,owner})),
    columns:["resolved","same","inside","level"],matrix:x.table.map(row=>row.map(pair)),
    selected:copy(x.selected),copies:x.copies.map(copy),
    inside:x.trace&&evidence(x.trace.inner),outside:x.trace&&evidence(x.trace.outer)};
}
async function record(v:PortStudy,source:string){
  const body={format:reviewFormat,source,scope:v.root.path,
    settings:{direction:v.index.direction,ports:v.settings},result:detail(v),external_action_authorized:false};
  return {...body,study:"pc_"+await sha256Hex(canonicalJson(body))};
}
export async function exportPorts(v:PortStudy){
  const file=await record(v,await releaseId(v.index.a.book));
  if(new TextEncoder().encode(JSON.stringify(file)).length>maxFile)fail("Reduce the review to keep it under 2 MiB.");
  return file;
}

// Compare to a regenerated document. Only descend into keys and levels
// present in the trusted result, even when given deeply nested JSON.
function equal(actual:unknown,expected:unknown):boolean{
  if(actual===expected)return true;
  if(!actual||!expected||typeof expected!=="object"||typeof actual!=="object")return false;
  if(Array.isArray(expected)!==Array.isArray(actual))return false;
  const rows=Object.entries(expected).filter(([,v])=>v!==undefined);
  return Object.keys(actual).length===rows.length&&rows.every(([k,v])=>Object.hasOwn(actual,k)&&equal(Reflect.get(actual,k),v));
}
export async function restorePorts(a:Assembly,path:string,focus:string,text:string){
  if(new TextEncoder().encode(text).length>maxFile)fail("Choose a JSON file up to 2 MiB.");
  const file=JSON.parse(text);
  if(file?.format===ruleFormat){
    const r=contract.safeParse(file);
    if(!r.success)fail("Choose valid port requirements.");
    const {from:fromPort,to:toPort}=r.data.rules[0];
    return {reused:true,view:run(a,path,{focus,fromPort,toPort},undefined,r.data)};
  }
  if(file?.format!==reviewFormat||!rootPath.safeParse(file.scope).success)fail("Choose a Fabric1 port review or rule file.");
  const source=await releaseId(a.book);
  if(file.source!==source)fail("Load the original system revision to check its review.");
  const q=review.safeParse(file.settings);
  if(!q.success)fail("Check the saved review settings.");
  const v=run(a,file.scope,q.data.ports,q.data.direction);
  if(!equal(file,await record(v,source)))fail("The port evidence does not match this revision and selection.");
  return {reused:false,view:v};
}

export async function inspectPorts(a:Assembly,path:string,input:unknown,offset=0,limit=12){
  const parsed=query.safeParse(input);
  if(!parsed.success)fail("Check ports, direction, section and optional saved rules.");
  const {section,ports,expected,expectedStudy,direction,contract}=parsed.data;
  if(section!=="summary"&&(!expected||!expectedStudy))fail("Pin expected and expectedStudy before reading evidence.");
  if(section==="summary"&&offset)fail("Use ports.first to check another copy page.");
  if(ports.first&&!expected)fail("Pin expected to review more copies.");
  const source=await releaseId(a.book);
  if(expected&&expected!==source)fail("The source system changed. Start a new review.");
  const v=run(a,path,ports,direction,contract);
  const {study}=await record(v,source);
  if(expectedStudy&&expectedStudy!==study)fail("The port review changed. Repeat its summary.");
  const head={source,study,section,external_action_authorized:false};
  if(section==="summary")return {...head,...v.summary,focusStatus:v.settings.rules.length?v.selected.status:"unset",
    exits:v.trace?.outer.steps.filter(e=>e.phase==="exit").length,returns:v.trace?.outer.excursions};
  const size=(x:unknown)=>new TextEncoder().encode(JSON.stringify(x)).length;
  if(section==="contract"){
    if(offset)fail("Read the contract from offset zero.");
    const rules=exportRules(v);
    if(size(rules)>12000)fail("Use bindings and checks to assemble a large contract.");
    return {...head,contract:rules};
  }
  function read<T>(rows:T[],project:(row:T,i:number)=>unknown){
    const items:unknown[]=[];
    let bytes=0;
    for(let i=offset;i<Math.min(offset+limit,rows.length);i++){
      const next=project(rows[i],i);
      bytes+=size(next)+(items.length?1:2);
      if(bytes>12000&&items.length)break;
      items.push(next);
    }
    const end=offset+items.length;
    return {...head,total:rows.length,items,next:end<rows.length?end:undefined};
  }
  if(section==="bindings")return read(v.ports,({id,name,kind,unit,declared,effective,owner,local})=>
    ({id,name,kind,unit:unit??null,declared,effective,owner,local}));
  if(section==="pairs")return read(v.table.flat(),p=>({...p,relation:describe(p)}));
  if(section==="copies"||section==="exceptions"){
    const rows=section==="copies"?v.copies:v.copies.filter(c=>c.status!=="pass");
    return {...read(rows,copy),first:v.summary.first,nextCopy:v.summary.nextCopy};
  }
  if(section==="checks")return read(v.settings.rules,(r,i)=>{
    const count=(state:string)=>v.copies.filter(c=>c.verdicts[i]===state).length;
    return {...r,index:i,focus:v.selected.verdicts[i],pass:count("pass"),fail:count("fail"),unknown:count("unknown")};
  });
  if(section==="levels")return read(v.net.chain,(n,level)=>({level,path:n.path,definition:n.definition,
    nearest:level===v.summary.level}));
  const t=section==="inside"||section==="local-cut"?v.trace?.inner:v.trace?.outer;
  if(!t)fail("Widen the scope to include both effective bindings.");
  const {steps,barrier,...stats}=t;
  if(section==="local-cut"||section==="host-cut"){
    if(!barrier)fail("There is a local path. Read inside for its wires.");
    const n=v.net.graph.size;
    return {...read(barrier.states,id=>({
      id,path:v.index.items[v.root.id+id%n].path,viaHost:id>=n
    })),cap:barrier.cap,scope:v.net.chain[barrier.cap].path};
  }
  return {...read(steps,(step,i)=>({step:i+1,...step})),...stats,excludedThrough:barrier?.cap};
}
