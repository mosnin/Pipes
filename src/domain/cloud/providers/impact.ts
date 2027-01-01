import {instanceOf,type Hierarchy} from "../hierarchy";
import {pathsOf} from "../paths";
import {invalid,type Plan} from "../plan";
import type {Project} from "../runtime";
import {status,type Condition,type Observation} from "./check";
import {issue,type Block,type AccessIssue} from "./access";
import {outageSpectrum} from "./loss";

export type Source={plan:Plan;version:string;hierarchy?:Hierarchy;project?:Project};
export type Snapshot={
  version:string;at:number;project?:string;rev?:number;
  tools:{name:string;status:Condition;reason?:AccessIssue}[];
  block?:Block;
};
type Scenario={lose?:string[];restore?:string[]};
const unique=(xs:string[])=>[...new Set(xs)].sort();

function compatible({plan,project}:Source){
  return pathsOf(plan).map((p,i)=>({id:i+1,decisions:p.decisions,skip:new Set(p.skipped)})).filter(p=>
    !project||plan.tasks.every(t=>{
      const w=project.work[t.id];
      if(w.phase==="pending")return true;
      if(w.phase==="skipped")return p.skip.has(t.id);
      return !p.skip.has(t.id)&&(!w.route||p.decisions.some(d=>d.task===t.id&&d.route===w.route));
    }));
}
export function requiredTools(source:Source) {
  const paths=compatible(source);
  return unique(source.plan.tasks.flatMap(t=>t.toolkit&&source.project?.work[t.id].phase!=="done"
    &&paths.some(p=>!p.skip.has(t.id))?[t.toolkit]:[]));
}
/** Public inspection never exposes the issuer, organization, actor, inventory
 * or tasks already settled by this project. Only the current check can start work. */
export function snapshot(source:Source,sample:Observation|undefined,now:number):Snapshot{
  const {version,project}=source;
  const tools=requiredTools(source).map(name=>{
    const value=status(sample,name,version,now);
    const reason=sample?.reasons?.[name];
    return {name,status:value,...(value==="unavailable"&&(reason==="absent"||reason==="instant")?{reason}:{})};
  });
  const block=issue(sample,tools);
  return {version,at:sample&&!tools.some(t=>t.status==="stale")?sample.at:now,
    ...(project?{project:project.id,rev:project.rev}:{}),...(block?{block}:{}),tools};
}
type Step={id:string;path?:string;original?:string;depth:number;from?:string;cause?:string;toolkit?:string;direct:boolean};
function cascade({plan,hierarchy,project}:Source,skip:Set<string>,available:Set<string>) {
  const steps=new Map<string,Step>();
  for(const t of plan.tasks){
    if(skip.has(t.id)||project?.work[t.id].phase==="done")continue;
    const instance=instanceOf(hierarchy,t.id);
    const direct=!!t.toolkit&&!available.has(t.toolkit);
    const step:Step={id:t.id,direct,depth:0,...(t.toolkit?{toolkit:t.toolkit}:{}),
      ...(instance?{path:instance.path,original:instance.task}:{})};
    if(direct)step.cause=t.toolkit;
    else for(const id of t.needs){
      // A wait-only dependency still blocks scheduling. Never propagate from
      // the skipped arm of a merge or through an already completed task.
      const prev=steps.get(id);
      if(prev?.cause&&(!step.cause||step.depth>prev.depth+1)){
        step.depth=prev.depth+1;step.from=id;step.cause=prev.cause;
      }
    }
    steps.set(t.id,step);
  }
  return [...steps.values()];
}
export function impactOf(source:Source,basis:Snapshot,scenario:Scenario={}){
  const {version,project}=source;
  const {lose=[],restore=[]}=scenario;
  if(basis.version!==version||basis.project!==project?.id||basis.rev!==project?.rev)invalid("Refresh the connection check for this revision.");
  const names=requiredTools(source);
  if(names.length!==basis.tools.length||names.some((t,i)=>t!==basis.tools[i].name))invalid("Recheck the required workspace connections.");
  if([...lose,...restore].some(t=>!names.includes(t))||unique([...lose,...restore]).length!==lose.length+restore.length)
    invalid("Choose each required toolkit at most once.");
  const available=new Set(basis.tools.flatMap(t=>(t.status==="available"||restore.includes(t.name))&&!lose.includes(t.name)?[t.name]:[]));
  const routes=compatible(source).map(({id,skip,decisions})=>{
    const steps=cascade(source,skip,available);
    const tools=unique(steps.flatMap(s=>s.toolkit?[s.toolkit]:[]));
    const missing=tools.filter(t=>!available.has(t));
    const direct=steps.filter(s=>s.direct).length;
    const waiting=steps.filter(s=>!s.direct&&s.cause).length;
    return {id,decisions,tools,missing,direct,waiting,steps};
  });
  if(!routes.length)invalid("The project history does not match this plan.");
  const open=routes.filter(p=>!p.missing.length);
  const tools=basis.tools.map(t=>{
    const requiring=routes.filter(p=>p.tools.includes(t.name));
    const tasks=unique(requiring.flatMap(p=>p.steps.flatMap(s=>s.toolkit===t.name?[s.id]:[])));
    return {...t,available:available.has(t.name),tasks,paths:requiring.map(p=>p.id),
      lost:requiring.filter(p=>p.missing.length===0).length,recovered:requiring.filter(p=>p.missing.length===1&&p.missing[0]===t.name).length};
  });
  const all=unique(routes.flatMap(p=>p.missing));
  const choices=[...new Map(routes.filter(p=>p.missing.length).map(p=>[p.missing.join(","),p.missing])).values()]
    .map(group=>({group,opens:routes.filter(p=>p.missing.length&&p.missing.every(t=>group.includes(t))).map(p=>p.id)}))
    .sort((a,b)=>a.group.length-b.group.length||b.opens.length-a.opens.length);
  const block=basis.block??issue(undefined,basis.tools);
  const repairs=block?[]:choices.filter((a,i)=>!choices.slice(0,i).some(b=>b.group.every(t=>a.group.includes(t))));
  return {at:basis.at,version,...(block?{block}:{}),...(project?{project:project.id,rev:project.rev}:{}),
    hypothetical:!!(lose.length||restore.length),lose,restore,tools,routes,open:open.length,total:routes.length,
    repairs,restoreAll:all,loss:outageSpectrum(open.map(p=>p.tools))};
}
export type Impact=ReturnType<typeof impactOf>;
export type Route=Impact["routes"][number];
export function chain(p:Route,id:string){
  const ids=[id];
  const byId=new Map(p.steps.map(s=>[s.id,s]));
  let parent=byId.get(id)?.from;
  while(parent){ids.unshift(parent);parent=byId.get(parent)?.from;}
  return ids;
}
