import { z } from "zod";
import { dependents, inputsFor, invalid, parse, planOf, policySchema, CLOUD_LIMITS, attemptsFor,
  type Plan, type Policy, type TaskInput } from "./plan";
import { pathsOf } from "./paths";
import type { Version } from "./records";
import { combineMeters,type Project } from "./runtime";
import { checkSharedText } from "./shared-text";

export const BOUNDARY_LIMITS={ parts:16, depths:16, instances:256, links:96 };
const key=z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/).refine(id=>!Object.hasOwn(Object.prototype,id));
const portList=z.array(key).min(1).max(CLOUD_LIMITS.dependencies).refine(list=>new Set(list).size===list.length);
const instance=key.refine(id=>id.length<=24,"Keep the instance ID under 25 characters.");
const reference=z.string().regex(/^bp_[a-f0-9]{20,32}$/);
export const wiringSchema=z.strictObject({
  parts:z.array(z.strictObject({
    id:instance, version:reference, label:z.string().trim().min(1).max(80).optional()
  })).min(1).max(BOUNDARY_LIMITS.parts),
  links:z.array(z.strictObject({
    from:instance,to:instance,mode:z.enum(["results","wait"]).default("wait"),
    send:portList.optional(),receive:portList.optional()
  })).max(BOUNDARY_LIMITS.links).default([])
});
export const compositionSchema=z.strictObject({
  name:z.string().trim().min(1).max(100),goal:z.string().trim().min(1).max(1200),
  wiring:wiringSchema,policy:policySchema.partial().optional()
});
export type Wiring=z.output<typeof wiringSchema>;
export type CompositionInput=z.input<typeof compositionSchema>;
export type Frame={
  feedback?: import("./feedback").Feedback;
  path:string; version:string; name:string; original:string; policy:Policy; adapted?:boolean;
  /** Compiled task ID in the outermost project -> ID inside this pinned version. */
  members:Record<string,string>;
};
export type Hierarchy={ format:"fabric1.composition.v1"; frames:Frame[]; feedback?:import("./feedback").Feedback; wiring?:Wiring };
export const parentPath=(path:string)=>path.includes(".") ? path.slice(0,path.lastIndexOf(".")) : "";
export const frameDepth=(path:string)=>path.split(".").length;
export function shape(h?:Hierarchy) {
  return h ? {instances:h.frames.length, depth:Math.max(...h.frames.map(f=>frameDepth(f.path)))} : undefined;
}
export function ports(plan:Plan) {
  const children=dependents(plan);
  return {
    inputs:plan.tasks.filter(t=>!t.needs.length).map(t=>t.id),
    outputs:plan.tasks.filter(t=>!children.get(t.id)?.length).map(t=>t.id)
  };
}

/** Rebase all internal references. No new executable task or dynamically
 * resolved reference is created by mounting an instance. */
export function namespaceTask(source:Plan["tasks"][number],names:Map<string,string>):TaskInput {
  const rename=(id:string)=>names.get(id) ?? invalid("Unresolved task in the pinned system.");
  const a=source.turn?.agreement;
  return {...source,id:rename(source.id),needs:source.needs.map(rename),
    ...(a?{turn:{...source.turn!,agreement:{...a,input:{...a.input,
      cells:a.input.cells.map(c=>({...c,id:rename(c.id)}))}}}}:{}),
    ...(source.rule?.source ? {rule:{...source.rule,source:rename(source.rule.source)}}:{}),
    ...(source.guard?.source ? {guard:{...source.guard,source:rename(source.guard.source)}}:{}),
    ...(source.duties ? {duties:source.duties.map(d=>({...d,group:rename(d.group)}))}:{}),
    ...(source.when ? {when:{...source.when,task:rename(source.when.task)}}:{}),
    ...(source.merge ? {merge:source.merge.map(rename)}:{}),
    ...(source.waitOnly ? {waitOnly:source.waitOnly.map(rename)}:{})
  };
}
export type Projection = Pick<Version, "id" | "plan" | "pins" | "hierarchy"> & { state: "projection" };
export function pinnedNames(v:Pick<Version, "plan">,ordinal:number) {
  return new Map(v.plan.tasks.map((t,i)=>[t.id,"part"+ordinal+"_t"+(i+1)]));
}

export function mount(part:Wiring["parts"][number],v:Version | Projection,names:Map<string,string>):Frame[] {
  const frame:Frame={path:part.id,version:v.id,name:part.label??v.plan.name,original:v.plan.name,policy:v.plan.policy,
    ...(v.hierarchy?.feedback ? {feedback:v.hierarchy.feedback}:{}),
    members:Object.fromEntries([...names].map(([k,alias])=>[alias,k]))};
  const nested=v.hierarchy?.frames.map(f=>({...f,path:part.id+"."+f.path,
    members:Object.fromEntries(Object.entries(f.members).map(([k,local])=>
      [names.get(k)??invalid("The source boundary has an unknown task."),local]))}))??[];
  return [frame,...nested];
}

export function hierarchy(frames:Frame[],wiring?:Wiring):Hierarchy {
  if(frames.length>BOUNDARY_LIMITS.instances || frames.some(f=>frameDepth(f.path)>BOUNDARY_LIMITS.depths))
    invalid("A release can include at most 256 system instances and 16 nested levels.");
  const result:Hierarchy={format:"fabric1.composition.v1",frames,...(wiring?{wiring}:{})};
  checkSharedText(result);
  return result;
}

/** The goal composer adds local checks around its serially mounted systems. */
export function composedHierarchy(modules:Version[]) {
  if(!modules.length) return undefined;
  return hierarchy(modules.flatMap((v,i)=>mount({id:"part"+(i+1),version:v.id},v,pinnedNames(v,i+1))));
}

export function parseComposition(input:unknown) {
  const data=parse(compositionSchema,input);
  checkSharedText(data);
  const ids=new Set(data.wiring.parts.map(p=>p.id));
  if(ids.size!==data.wiring.parts.length) invalid("Choose a different ID for every instance.");
  const pairs=new Set<string>();
  for (const link of data.wiring.links) {
    if(link.from===link.to || !ids.has(link.from) || !ids.has(link.to)) invalid("Connect two different known instances.");
    const pair=link.from+"."+link.to;
    if(pairs.has(pair)) invalid("Choose one connection for each pair of systems.");
    pairs.add(pair);
    if(link.mode==="wait" && (link.send || link.receive)) invalid("Wait-only links carry no answers. Remove the port selection.");
  }
  // Catch cycles before loading published sources or enumerating paths.
  const resolved=new Set<string>();
  while(resolved.size<ids.size) {
    const next=[...ids].find(i=>!resolved.has(i) && data.wiring.links.every(l=>l.to!==i || resolved.has(l.from)));
    if(!next) invalid("Circular system dependencies cannot run. Put bounded feedback inside a component.");
    resolved.add(next);
  }
  return data;
}

/** A link waits for the entire upstream instance. Only selected outputs
 * cross its boundary. All other dependencies are scheduling barriers. */
export function composeSystems(input:unknown,versions:Version[]) {
  return compile(input, versions, false);
}

/** Hypothetical ancestors are for read-only inspection. They never enter
 * the catalog or qualify as a published dependency of a saved draft. */
export function projectComposition(input: unknown, versions: (Version | Projection)[]) {
  return compile(input, versions, true);
}

function compile(input: unknown, versions: (Version | Projection)[], planning: boolean) {
  const spec=parseComposition(input);
  const {parts,links}=spec.wiring;
  const lookup=new Map(versions.map(v=>[v.id,v]));
  const frames:Frame[]=[],pins=new Map<string,string>();
  const sources:string[]=[];
  let size=0;
  let attempts:number=CLOUD_LIMITS.attempts;
  const mounted=new Map(parts.map((part,i)=>{
    const v=lookup.get(part.version);
    if(!v || (v.state!=="published" && !(planning && v.state==="projection"))) invalid("Each component must be a published version in this workspace.");
    size+=v.plan.tasks.length;
    if(size>CLOUD_LIMITS.tasks) invalid("The combined system exceeds 128 tasks.");
    if(!sources.includes(v.id)) sources.push(v.id);
    for(const [id,digest] of Object.entries(v.pins)) {
      if(pins.has(id) && pins.get(id)!==digest) invalid("These systems require different revisions of a shared workflow.");
      pins.set(id,digest);
    }
    for(const task of v.plan.tasks) {
      if(task.workflowId && !Object.hasOwn(v.pins,task.workflowId)) invalid("The workflow has no pinned revision.");
    }
    attempts=Math.min(attempts,v.plan.policy.attempts);
    const names=pinnedNames(v,i+1);
    frames.push(...mount(part,v,names));
    const boundary=ports(v.plan);
    if(links.some(l=>l.from===part.id) && pathsOf(v.plan).some(p=>boundary.outputs.some(k=>p.skipped.includes(k))))
      invalid("Merge conditional exits in "+part.id+" before connecting its outputs.");
    const tasks=v.plan.tasks.map(t=>namespaceTask(t,names));
    return [part.id,{names,tasks,...boundary}] as const;
  }));
  for(const {from,to,mode,send,receive} of links) {
    const left=mounted.get(from)!,right=mounted.get(to)!;
    if(send?.some(id=>!left.outputs.includes(id)) || receive?.some(id=>!right.inputs.includes(id)))
      invalid("Use only exit tasks on "+from+" and entry tasks on "+to+".");
    for (const task of right.inputs) {
      const entry=right.tasks.find(t=>t.id===right.names.get(task))!;
      for (const output of left.outputs) {
        const source=left.names.get(output)!;
        entry.needs!.push(source);
        if(mode==="wait" || (send && !send.includes(output)) || (receive && !receive.includes(task))) {
          (entry.waitOnly??=[]).push(source);
        }
      }
    }
  }
  if(spec.policy?.attempts!==undefined && spec.policy.attempts>attempts)
    invalid("Retry limit exceeds a component allowance. Use at most "+attempts+" attempts.");
  const plan=planOf({name:spec.name,goal:spec.goal,tasks:[...mounted.values()].flatMap(m=>m.tasks),
    policy:{...spec.policy,attempts:spec.policy?.attempts??Math.min(2,attempts)}});
  checkSharedText(plan);
  return {plan,sources,pins:Object.fromEntries(pins),hierarchy:hierarchy(frames,spec.wiring)};
}

/** Identify one task without putting a complete version or sibling results
 * in a worker's context. Paths refer to this project's immutable release. */
export function instanceOf(h:Hierarchy|undefined,task:string) {
  const chain=h?.frames.filter(f=>Object.hasOwn(f.members,task));
  const leaf=chain?.at(-1);
  if(!chain || !leaf) return undefined;
  return {path:leaf.path,version:leaf.version,task:leaf.members[task],names:chain.map(f=>f.name)};
}

export function measurePart(plan:Plan,frame?:Frame,project?:Project) {
  const has=(key:string)=>!frame || Object.hasOwn(frame.members,key);
  const tasks=plan.tasks.filter(t=>has(t.id));
  const finish=new Map<string,number>(),interior=new Set<string>();
  let cap=0,onePass=0,approvals=0,effects=0;
  for(const t of tasks) {
    const needs=t.needs.filter(has);
    needs.forEach(i=>interior.add(i));
    finish.set(t.id,t.durationMs+Math.max(0,...needs.map(k=>finish.get(k)!)));
    onePass+=t.costMicros;
    cap+=t.costMicros*attemptsFor(t,plan.policy);
    if(t.kind==="approval") approvals++;
    if(t.effect==="external") effects++;
  }
  const local=(id:string)=>frame?.members[id]??id;
  function measured(p:Project) {
    const items=tasks.map(t=>p.work[t.id]);
    const closed=items.filter(i=>i.phase==="done" || i.phase==="skipped").length;
    const blocked=items.some(i=>i.phase==="rejected" || i.phase==="failed");
    const active=items.filter(i=>i.phase==="leased" || i.phase==="waiting").length;
    const uncertain=items.filter(i=>i.phase==="uncertain").length;
    const start=Math.min(...items.map(i=>i.firstClaimedAt??i.finishedAt??Infinity));
    const end=Math.max(...items.map(i=>i.finishedAt??-Infinity));
    const usage=combineMeters(...items.map(i=>i.usage));
    return {done:items.filter(i=>i.phase==="done").length,skipped:items.filter(i=>i.phase==="skipped").length,
      active,uncertain,state:uncertain?"uncertain":blocked?"failed":closed===items.length?"completed":
        (p.state!=="running" ? p.state : active || isFinite(start) ? "running":"pending"),
      attempts:items.reduce((n,i)=>n+i.attempt,0),spentMicros:items.reduce((n,i)=>n+i.charged,0),
      ...(usage.receipts ? {usage}:{}),
      ...(isFinite(start) && end>=start && closed===items.length ? {spanMs:end-start}:{})};
  }
  return {path:frame?.path??"",name:frame?.name??plan.name,...(frame?.adapted?{adapted:true}:{}),...(frame?{version:frame.version,original:frame.original}:{}),
    tasks:tasks.length,approvals,effects,nominalPathMs:Math.max(0,...finish.values()),onePassMicros:onePass,reserveMicros:cap,
    inputs:tasks.filter(t=>!t.needs.some(has)).map(t=>local(t.id)),
    outputs:tasks.filter(t=>!interior.has(t.id)).map(t=>local(t.id)),
    ...(project?{observed:measured(project)}:{})};
}

export type GroupLink={ from:string; to:string; data:number; waits:number };
export function outline(plan:Plan,h:Hierarchy|undefined,path="",project?:Project) {
  const frame=h?.frames.find(f=>f.path===path);
  if(path && !frame) invalid("Choose a system path in this version.");
  const children=h?.frames.filter(f=>parentPath(f.path)===path)??[];
  const owner=new Map<string,string>();
  for(const f of children) for(const id of Object.keys(f.members)) owner.set(id,f.path);
  const tasks=plan.tasks.filter(t=>!frame || Object.hasOwn(frame.members,t.id));
  const visible=new Set(tasks.map(t=>t.id));
  const bundles=new Map<string,GroupLink>();
  const key=(id:string)=>owner.get(id)??"#"+id;
  for (const t of tasks) {
    const to=key(t.id),sources=inputsFor(t);
    for (const dep of t.needs) {
      const from=key(dep);
      if(!visible.has(dep) || from===to) continue;
      const k=from+":"+to;
      const link=bundles.get(k)??{from,to,data:0,waits:0};
      if(sources.includes(dep)) link.data++; else link.waits++;
      bundles.set(k,link);
    }
  }
  return {scope:measurePart(plan,frame,project),
    children:children.map(child=>measurePart(plan,child,project)),
    local:tasks.filter(t=>!owner.has(t.id)).map(t=>({id:t.id,local:frame?.members[t.id]??t.id,title:t.title,
      kind:t.kind,...(project ? {state:project.work[t.id].phase}:{})})),
    links:[...bundles.values()]};
}

/** A later revision may carry the instance grouping forward even when a
 * learned schedule or decision rule changed a member. Mark every affected
 * boundary and avoid offering an exact rebuild from the old wiring. */
export function revisedHierarchy(before:Version,next:Plan) {
  if (!before.hierarchy) return undefined;
  const byId=new Map(before.plan.tasks.map(t=>[t.id,t]));
  const changed=new Set(next.tasks.filter(t=>JSON.stringify(byId.get(t.id))!==JSON.stringify(t)).map(t=>t.id));
  if(!changed.size) return before.hierarchy;
  const frames=before.hierarchy.frames.map(f=>Object.keys(f.members).some(id=>changed.has(id))?{...f,adapted:true}:f);
  return hierarchy(frames);
}
