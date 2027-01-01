import {z} from "zod";
import {canonicalJson, sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {address,fail} from "../format";
import {releaseId} from "../release";
import {indexStructure} from "../structure/tree";
import {analyzeRoutes,settings} from "./study";
import {analyzeCauses,assumptions} from "./causes";
import {prepareProtection,planSettings,type ProtectionStudy} from "./plans";
import {maxFile} from "./report";

export const format="fabric1.protection.v1";
const request=settings.extend({
  direction:z.enum(["influence","wiring"]).default("influence"),
  causes:assumptions, protection:planSettings
});
const index=z.number().int().min(0).max(4095).optional();
const query=request.extend({
  expected:z.string().regex(/^fs_[0-9a-f]{64}$/).optional(),
  expectedStudy:z.string().regex(/^fp_[0-9a-f]{64}$/).optional(),
  section:z.enum(["summary","selection","controls","coverage","duties","survivor","failures","obstacles","crossing","events","options"]).default("summary"),
  control:index,duty:index,obstacle:index
});

function record(study:ProtectionStudy,source:string){
  const {c:{r,options:causes},options:protection,plan}=study;
  return {format,source,scope:r.view.root.path,
    settings:{focus:r.from.path,to:r.to.path,direction:r.index.direction,depth:r.view.level,
      omit:[...r.omit].sort((a,b)=>a-b),causes,protection},result:plan,external_action_authorized:false};
}
function run(a:Assembly,path:string,q:z.output<typeof request>){
  const {focus,to,direction,depth,omit,causes,protection}=q;
  const r=analyzeRoutes(indexStructure(a,direction),path,{focus,to,depth,omit});
  return prepareProtection(analyzeCauses(r,causes),protection);
}
export async function exportProtection(study:ProtectionStudy){
  const body=record(study,await releaseId(study.c.r.index.a.book));
  const file={...body,study:"fp_"+await sha256Hex(canonicalJson(body))};
  if(new TextEncoder().encode(JSON.stringify(file)).length>maxFile)fail("Reduce the plan to keep its study under 2 MiB.");
  return file;
}
export async function restoreProtection(a:Assembly,text:string){
  if(new TextEncoder().encode(text).length>maxFile)fail("Choose a protection study up to 2 MiB.");
  const file=JSON.parse(text);
  if(file?.format!==format||!z.union([address,z.literal("")]).safeParse(file.scope).success)fail("Choose a Fabric1 protection study.");
  const source=await releaseId(a.book);
  if(file.source!==source)fail("Open the original system revision first.");
  const parsed=request.safeParse(file.settings);
  if(!parsed.success)fail("Choose a file with valid protection settings.");
  const study=run(a,file.scope,parsed.data);
  if(canonicalJson(file)!==canonicalJson(await exportProtection(study)))
    fail("The proposed changes or protection evidence do not match the recalculation.");
  return study;
}

export async function inspectProtection(a:Assembly,path:string,input:unknown,offset=0,limit=12){
  const parsed=query.safeParse(input);
  if(!parsed.success)fail("Check the protection settings, endpoints, changes and section.");
  const {section,expected,expectedStudy,duty,control,obstacle,...q}=parsed.data;
  if((section==="coverage")!==(control!==undefined))fail("Use one change ID only for coverage.");
  if((section==="survivor"||section==="failures")!==(duty!==undefined))fail("Choose one route for a path or failure list.");
  if((section==="crossing"||section==="events"||section==="options")!==(obstacle!==undefined))
    fail("Choose one loss for its crossing, events or options.");
  if((section!=="summary"||offset)&&!expectedStudy)fail("Pin expectedStudy before reading plan evidence.");
  if((q.protection.controls!==undefined||q.omit.length||q.causes.excluded.length||q.causes.events.length)&&!expected)
    fail("Pin expected before using numeric event or wire IDs.");
  const source=await releaseId(a.book);
  if(expected&&expected!==source)fail("The system changed. Request a new plan.");
  const x=run(a,path,q);
  const study="fp_"+await sha256Hex(canonicalJson(record(x,source)));
  if(expectedStudy&&expectedStudy!==study)fail("The protection study changed. Check the source and assumptions.");
  const {summary,plan,pairs,problem,used,selected}=x;
  const {controls,events}=problem;
  const head={source,study,section,external_action_authorized:false};
  if(section==="summary")return {...head,scope:path,focus:q.focus,to:q.to,direction:q.direction,omitted:q.omit.length,...summary};
  function read<T>(rows:T[],project:(item:T,i:number)=>unknown){
    const items:unknown[]=[],encoder=new TextEncoder();
    let size=0;
    for(let i=offset;i<Math.min(rows.length,offset+limit);i++){
      const row=project(rows[i],i);
      size+=encoder.encode(JSON.stringify(row)).length;
      if(size>12000&&items.length)break;
      items.push(row);
    }
    const end=offset+items.length;
    return {...head,control,duty,obstacle,total:rows.length,items,next:end<rows.length?end:undefined};
  }
  const action=(id:number)=>{
    const {name,cost,state,events,wires}=controls[id];
    return {id,name,cost,state,events:events.length,wires:wires.length,chosen:selected.has(id),charge:used[id]};
  };
  function wire(rank:number) {
    const {source:from,target:to}=x.c.r.byRank.get(rank)!.wire;
    return {rank,from,to,shielded:x.shielded.has(rank)};
  }
  const cause=(id:number)=>({id,name:events[id].name,cost:events[id].cost,prevented:x.prevented.has(id)});
  if(section==="selection")return read(plan.selected,action);
  if(section==="controls")return read(controls,(_,id)=>action(id));
  if(section==="duties")return read(pairs,(p,id)=>{
    const result=(row:typeof plan.before[number]|undefined)=>row?{
      verdict:row.verdict,lower:row.lower,upper:row.upper,proof:row.proof,steps:row.survivor.length,events:row.events.length
    }:undefined;
    return {id,...p,before:result(plan.before[id]),after:result(plan.after[id])};
  });
  if(section==="obstacles")return read(plan.obstacles,(o,id)=>({
    id,duty:o.duty,loss:o.loss,events:o.events.length,crossing:o.crossing.length,options:o.options.length,charge:plan.charges[id]
  }));
  if(control!==undefined){
    const row=controls[control]??fail("Choose a change listed in controls.");
    return read([...row.events,...row.wires],(item,i)=>i<row.events.length?{event:cause(item)}:{wire:wire(item)});
  }
  if(duty!==undefined){
    if(!pairs[duty])fail("Choose a route listed in duties.");
    if(section==="survivor")return read(plan.after[duty]?.survivor??[],wire);
    return read(plan.before[duty].events,cause);
  }
  const item=plan.obstacles[obstacle!]??fail("Choose a loss listed in obstacles.");
  if(section==="crossing")return read(item.crossing,wire);
  if(section==="events")return read(item.events,cause);
  return read(item.options,action);
}