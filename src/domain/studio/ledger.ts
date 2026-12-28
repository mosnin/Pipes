import { generateSchedules, scheduleKey } from "./schedules/family";
import { scenario } from "./scenario";
import { traceKeys } from "./calibration/observations";
import { canonicalJson,sha256Hex } from "@/domain/runs/version";
import { releaseId,studyInfo,type IndexEntry,type StudyInfo,type StudyRecord,type Release } from "./release";
import { assemble,type Assembly } from "./assemble";
import { displacement, probeDirections } from "./resilience/spec";
import { study,materialize,requested,type Study,type StudySpec } from "./study";

export const INDEX="studio_index",LOG="studio_history";
export const STUDY_ENGINE="fabric1.dynamics.v1";
export const engineFor=(spec:StudySpec)=>
  spec.sizing ? "fabric1.sizing.v1" :
  spec.schedules ? "fabric1.schedules.v1" :
  spec.resilience ? "fabric1.resilience.v1" :
  spec.calibration ? "fabric1.calibration.v1" :
  spec.synthesis?.ranks ? "fabric1.ranks.v1" :
  spec.synthesis && spec.axes.length ? "fabric1.codesign.v1" :
  spec.synthesis ? "fabric1.architecture.v1" :
  spec.paired ? (spec.exercise ? "fabric1.hybrid.paired.v1" : "fabric1.dynamics.paired.v1") :
    spec.exercise ? "fabric1.hybrid.v1" : STUDY_ENGINE;
export const experimentId=async (workspace:string,release:string,engine:string,spec:StudySpec) =>
  "sx_"+(await sha256Hex(canonicalJson([workspace,engine,release,spec]))).slice(0,32);
export const subjectId=async(workspace:string,release:string) =>
  "sr_"+(await sha256Hex(canonicalJson([workspace,release]))).slice(0,32);

type Keys={design:string[];validation:string[]};
type Conditions=Keys & {scheduleSeries?:string;traces?:Keys; probes?:string[]};
export type LogEntry=StudyInfo & {conditions?:Conditions};
export type Exposure={
  studies:number; confirmed:number; trials:number; known:number;
  reserved:number; distinct:number; reused:number; seenInDesign:number;
};
export type Catalog={
  assemblies:(IndexEntry & {evidence?:Exposure})[];
  experiments:StudyInfo[];
  more?:boolean;
};

async function selection(a:Assembly,s:Study) {
  if (!s.improved) return undefined;
  let selected:Assembly;
  try { selected=assemble(materialize(a,s.candidates[s.selected])); }
  catch { return undefined; }
  return releaseId(selected.book);
}

/** The history index never stores a second copy of the model or the trial
 * series. Use one key per operating condition, independent of phase, order,
 * objective, candidate grid or gratuitous repetitions of default settings.
 * Compare only within an exact source version and event scenario. */
function scheduleInfo(s:Study) {
  const t=s.schedules;
  if(!t) return;
  return {orders:t.orders,passes:t.designs[s.selected].passes,
    ...(s.selected?{reference:t.designs[0].passes}:{}),gains:t.gains.length,regressions:t.regressions.length,
    uncertain:t.uncertain.length,overlap:t.overlap.length};
}

function challengeInfo(s:Study) {
  const r=s.resilience;
  if (!r || !s.spec.resilience) return;
  const test=s.spec.resilience;
  return {simulations:r.simulations,rounds:r.history.length,generated:s.spec.design.length-r.initial,
    status:r.status,families:new Set(test.validation.map(x=>canonicalJson(displacement(test,x,true)))).size};
}

export async function summarizeStudy(workspace:string,release:string,a:Assembly,s:Study) {
  const engine=engineFor(s.spec);
  const id=await experimentId(workspace,release,engine,requested(s));
  const record:StudyRecord={
    id,release,engine,study:s,created:new Date().toISOString(),
    candidates:s.candidates.length,trials:s.trials.length,selected:s.selected,
    confirmed:s.confirmed,safe:s.safe,improved:s.improved,
    ...(s.spec.exercise ? {exercise:s.spec.exercise} : {}),
    ...(s.resilience ? {challenge:challengeInfo(s)} : {}),
    ...(s.schedules ? {schedules:scheduleInfo(s)} : {})
  };
  const choice=await selection(a,s);
  if (choice) record.choice=choice;
  if(s.spec.schedules) {
    const spec=s.spec.schedules;
    const family=generateSchedules(a,spec);
    // Adding a case to the source must not make every old validation
    // result look unseen. Compare the same model with its scenarios omitted.
    const {scenarios:_scenarios,...base}=a.book;
    const scheduleSeries=await releaseId(base);
    const exposure=async(key:string)=>(await sha256Hex(canonicalJson([workspace,scheduleSeries,"schedule",key]))).slice(0,32);
    const conditions:Conditions={
      scheduleSeries,design:await Promise.all((spec.required??[]).map(id=>exposure(scheduleKey(a,scenario(a,id))))),
      validation:await Promise.all(family.orders.map(o=>exposure(scheduleKey(a,o.exercise))))
    };
    return {record,log:{...studyInfo(record),conditions}};
  }
  const key=(phase:"design"|"validation")=>async (settings:Record<string,number>,i:number,delta?:number[])=>{
    const inputs=Object.fromEntries(Object.entries(settings).filter(([k,n])=>a.controls.get(k)!==n));
    const test=s.spec.resilience;
    const direction=test?displacement(test,delta??test[phase][i],true):[];
    // Keep an undisturbed run comparable to a prior ordinary experiment.
    const basis=[workspace,release,s.spec.exercise??null,inputs,...(direction.length?[direction]:[])];
    return (await sha256Hex(canonicalJson(basis))).slice(0,32);
  };
  const conditions:Conditions={
    design:await Promise.all(s.spec.design.map((v,i)=>key("design")(v,i))),validation:await Promise.all(s.spec.validation.map((v,i)=>key("validation")(v,i)))
  };
  const config=s.spec.resilience;
  if (config?.challenge && s.resilience?.history.length) {
    const row=s.spec.design[config.challenge.condition];
    const probes=probeDirections(config,s.resilience.history.map(r=>r.delta));
    conditions.probes=await Promise.all(probes.map(delta=>key("design")(row,0,delta)));
  }
  if (s.spec.calibration) {
    const traces=traceKeys(s.spec.calibration,a.book.time);
    const ids=await Promise.all(traces.map(async t=>(await sha256Hex(canonicalJson([workspace,release,t]))).slice(0,32)));
    conditions.traces={design:ids.slice(0,s.spec.design.length),validation:ids.slice(s.spec.design.length)};
  }
  return {record,log:{...studyInfo(record),conditions}};
}

export function catalog(versions:IndexEntry[],logs:LogEntry[],more=false):Catalog {
  const studies=[...new Map(logs.map(v=>[v.id,v])).values()];
  const tracker=()=>({design:new Set<string>(),use:new Map<string,number>()});
  type Tracker=ReturnType<typeof tracker>;
  const related=new Map<string,Tracker>();
  const known=new Map<string,Tracker & {stats:Exposure; traces:Tracker}>();
  function register({design,use}:Tracker,values:Keys) {
    for(const key of values.design) design.add(key);
    // Opposite signs in one experiment form one exposure to this family.
    for(const key of new Set(values.validation)) use.set(key,(use.get(key)??0)+1);
  }
  function exposure({design,use}:Tracker,keys:string[]) {
    return {reused:keys.filter(k=>use.get(k)!>1).length,seenInDesign:keys.filter(k=>design.has(k)).length};
  }
  for(const s of studies) {
    let item=known.get(s.release);
    if (!item) {
      item={stats:{studies:0,confirmed:0,trials:0,known:0,reserved:0,distinct:0,reused:0,seenInDesign:0},
        ...tracker(),traces:tracker()};
      known.set(s.release,item);
    }
    item.stats.studies++;
    if(s.confirmed) item.stats.confirmed++;
    item.stats.trials+=s.trials;
    if(!s.conditions) continue;
    item.stats.known++;
    item.stats.reserved+=s.conditions.validation.length;
    register(item,s.conditions);
    const series=s.conditions.scheduleSeries;
    if(series) {
      const all=related.get(series)??tracker();
      register(all,s.conditions);
      related.set(series,all);
    }
    for(const probe of s.conditions.probes??[]) item.design.add(probe);
    if(s.conditions.traces) register(item.traces,s.conditions.traces);
  }
  for(const {stats,design,use} of known.values()) {
    stats.distinct=use.size;
    for(const [key,count] of use) {
      if(count>1) stats.reused++;
      if(design.has(key)) stats.seenInDesign++;
    }
  }
  return {
    assemblies:versions.map(v=>known.has(v.id) ? {...v,evidence:known.get(v.id)!.stats} : v),
    experiments:studies.map(({conditions,coverage:_previous,...s})=>{
      if(!conditions) return s;
      const item=known.get(s.release)!;
      const coverage={design:conditions.design.length,reserved:conditions.validation.length,
        ...exposure(conditions.scheduleSeries ? related.get(conditions.scheduleSeries)! : item,conditions.validation),
        ...(conditions.traces?{traces:exposure(item.traces,conditions.traces.validation)}:{})};
      return {...s,coverage};
    }),
    ...(more ? {more:true} : {})
  };
}

export type Recheck={id:string;release:string;engine:string;status:"matched"|"different"|"unsupported";
  cases:number;differences:number;first?:number;choice?:string;issues:string[]};

/** Recompute without trusting the stored winner, stage summaries or event
 * records. Numeric reproducibility and design acceptance are separate. */
export async function recheck(workspace:string,source:Release,record:StudyRecord):Promise<Recheck> {
  const {id,release,engine,study:previous}=record;
  const issues:string[]=[];
  const result:Recheck={id,release,engine,status:"different",cases:0,differences:0,issues};
  if(engineFor(requested(previous))!==engine) return {...result,status:"unsupported",issues:["engine"]};
  if(await releaseId(source.book)!==release || source.id!==release) issues.push("source");
  if(await experimentId(workspace,release,engine,requested(previous))!==id) issues.push("identity");
  if(issues.length) return result;
  const a=assemble(source.book),fresh=study(a,requested(previous));
  result.cases=fresh.trials.length;
  const equal=(a:unknown,b:unknown)=>canonicalJson(a??null)===canonicalJson(b??null);
  for(let i=0;i<Math.max(fresh.trials.length,previous.trials.length);i++) {
    if(!equal(fresh.trials[i],previous.trials[i])) {
      result.first??=i;
      result.differences++;
    }
  }
  if(result.differences) issues.push("cases");
  if(fresh.schedules || previous.schedules || record.schedules) {
    if(!equal(fresh.spec,previous.spec)) issues.push("expanded schedules");
    if(!equal(scheduleInfo(fresh),record.schedules)) issues.push("schedule summary");
  }
  if (fresh.resilience || previous.resilience) {
    if (!equal(fresh.spec,previous.spec)) issues.push("expanded design");
    if (!equal(challengeInfo(fresh),record.challenge)) issues.push("challenge summary");
  }
  for(const key of ["candidates","search","fit","resilience","schedules","reducedTiming","verification","comparison","largestDrift","selected","confirmed","safe","improved"] as const)
    if(!equal(fresh[key],previous[key])) issues.push(key);
  if(record.trials!==fresh.trials.length || record.candidates!==fresh.candidates.length ||
    record.selected!==fresh.selected || record.confirmed!==fresh.confirmed || record.safe!==fresh.safe || record.improved!==fresh.improved ||
    record.exercise!==fresh.spec.exercise && record.exercise!==undefined) issues.push("summary");
  const choice=await selection(a,fresh);
  if(choice) result.choice=choice;
  if(record.choice!==undefined && choice!==record.choice) issues.push("choice");
  if(!issues.length) result.status="matched";
  return result;
}
