import type { Assembly } from "../assemble";
import { designTrials, evaluate } from "../evaluate";
import { BOUNDS, fail, type Scenario } from "../format";
import { scenario } from "../scenario";
import { compareSteps } from "../pairs";
import { reducedExposure } from "../temporal/summary";
import type { Candidate, Progress, Study, StudySpec, Trial } from "../study";
import { freezeDesign, type FixedDesign } from "./design";
import { generateSchedules, type Family } from "./family";

export type ScheduleReport={
  orders:number;overlap:number[];regressions:number[];gains:number[];uncertain:number[];
  designs:(FixedDesign["summary"] & {passes:number;misses:number;errors:number;unstable:number;firstFail?:number})[];
};
function candidates(s:NonNullable<StudySpec["schedules"]>):Candidate[] {
  return [s.reference,...s.candidate?[s.candidate]:[]].map((policy,id)=>({
    id,settings:{},...(policy ? {schedule:{policy,required:s.required}}:{})
  }));
}

export function schedulePlan(a:Assembly,spec:StudySpec) {
  const s=spec.schedules??fail("Choose a schedule test.");
  if(spec.synthesis || spec.resilience || spec.calibration || spec.response || spec.exercise || spec.objective ||
    spec.axes.length || spec.design.length!==1 || Object.keys(spec.design[0]).length || spec.validation.length || spec.paired!==undefined)
    fail("Give generated schedules their own experiment. Choose finer to compare clocks.");
  if(!spec.finer && spec.maxEventShift!==undefined) fail("Enable the finer clock to check drift.");
  if(!s.candidate && (s.reference || s.required)) fail("Choose a candidate for design requirements or a reference policy.");
  if(s.reference && s.candidate) {
    const same=(q:typeof s.reference)=>q.rule??JSON.stringify([...q.cycle??[]].sort());
    if(same(s.reference)!==same(s.candidate)) fail("Compare policies for the same goal or set of services.");
  }
  const family=generateSchedules(a,s),choices=candidates(s);
  const designs=choices.length,orders=family.orders.length;
  const base=designs*orders,runs=base*(spec.finer?2:1);
  // Each constrained policy requires the requested walk and the actual
  // replay. Charge those scripts at their own length, including bindings.
  const required=(s.required??[]).map(id=>scenario(a,id));
  const walks=2*choices.filter(c=>!!c.schedule).length;
  const preparation=walks*required.length;
  const work=(base*(spec.finer?3:1)+preparation)*a.work;
  const scans=(t:Scenario,fine=false)=>{
    const {start,stop,dt}=a.book.time;
    const ticks=1+Math.round((stop-start)/(t.period??(fine?dt/2:dt)));
    return ticks*(1+t.commands.length+t.couplings.length);
  };
  const inspections=walks*required.reduce((n,t)=>n+scans(t),0)+designs*family.orders.reduce((n,{exercise:t})=>
    n+scans(t)+(spec.finer?scans(t,true):0),0);
  if(inspections>BOUNDS.studyWork) fail("Shorten the scripts or fix more slots. This plan needs "+inspections+" controller checks.");
  if(runs>BOUNDS.cases || work>BOUNDS.studyWork ||
    (spec.finer && a.work*2>BOUNDS.samples)) fail("Fix more initial slots or shorten the schedules. This plan needs "+runs+" trials and "+work+" sampled values.");
  if(runs*family.largest>12000) fail("Reduce the workload to at most 12,000 recorded commands.");
  return {family,choices,plan:{designs,orders,runs,preparation,work,inspections,commands:family.largest,overlap:family.overlap,period:family.period}};
}

export function evaluateOrder(a:Assembly,exercise:Scenario,finer=false) {
  // The generator has checked all clocks, offsets and bindings on the
  // original system. Guards and passive monitors preserve these addresses.
  return evaluate({...a,book:{...a.book,scenarios:[exercise]}},{},finer,false,exercise.id);
}

export function orderResults(data:Pick<Study,"trials"|"spec">,candidate:number,index:number) {
  const row=data.trials.find(t=>t.candidate===candidate && t.phase==="validation" && t.scenario===index);
  const fine=data.trials.find(t=>t.candidate===candidate && t.phase==="finer" && t.scenario===index+data.spec.design.length);
  const issues=fine?.pair?.reasons??[];
  return {row,fine,ok:!!row?.complete && (!data.spec.finer || !!fine?.pair?.ok),
    unstable:!!row?.error || (data.spec.finer && (!fine?.pair || issues.some(x=>x!=="criteria")))};
}

function summarize(spec:StudySpec,trials:Trial[],fixed:FixedDesign[],family:Family) {
  const results=fixed.map((_,i)=>family.orders.map(o=>orderResults({spec,trials},i,o.index)));
  const designs=fixed.map(({summary},i)=>{
    const cases=results[i];
    const first=cases.findIndex(c=>!c.ok);
    return {...summary,passes:cases.filter(c=>c.ok).length,misses:cases.reduce((n,c)=>n+(c.row?.events?.misses.length??0),0),
      errors:cases.filter(c=>c.row?.error||c.fine?.error).length,unstable:cases.filter(c=>c.unstable).length,
      ...(first>=0 ? {firstFail:first} : {})};
  });
  const report:ScheduleReport={orders:family.orders.length,overlap:family.overlap,designs,gains:[],regressions:[],uncertain:[]};
  for(const {index:i} of family.orders) {
    const old=results[0][i],next=results[results.length-1][i];
    if(old.unstable || next.unstable) report.uncertain.push(i);
    else if(next.ok && !old.ok) report.gains.push(i);
    else if(old.ok && !next.ok) report.regressions.push(i);
  }
  return report;
}

/** Both policies are fixed before any trial. The candidate is nominated
 * in the request and remains selected even when its score is worse.
 * The outcomes never guide an implicit search or modify the model. */
export function* runSchedules(source:Assembly,request:StudySpec,trial:(r:ReturnType<typeof evaluate>)=>Trial):Generator<Progress,Study> {
  const {choices,family,plan}=schedulePlan(source,request),s=request.schedules!;
  const spec={...request,design:(s.required??[]).map(()=>({})),validation:family.orders.map(()=>({}))};
  const fixed=choices.map(c=>freezeDesign(source,c.schedule));
  const selected=choices.length-1;
  const tolerance=request.maxEventShift??source.book.time.dt;
  const trials:Trial[]=[];
  let eventCount=0;
  for(const [candidate,{model}] of fixed.entries()) {
    const measure=designTrials(model);
    for(const {index,exercise} of family.orders) {
      let first:Trial|undefined;
      for(const finer of request.finer?[false,true]:[false]) {
        const phase=finer ? "finer" : "validation";
        const ref={candidate,phase,scenario:index+(finer ? spec.design.length : 0)} as const;
        yield {index:trials.length,total:plan.runs,phase};
        let row:Trial;
        try {
          row={...trial(measure({},finer,exercise)),...ref};
        } catch(error) {
          row={...ref,complete:false,error:error instanceof Error?error.message:"Trial failed.",cost:0,samples:0,
            passed:0,tested:0,unsafe:0,budgets:0,missing:0,observations:[],negatives:[],reserves:[],breaches:[]};
        }
        if(first) row.pair=compareSteps(first,row,{...spec,exercise:exercise.id},tolerance);
        else first=row;
        eventCount+=row.events?.steps.length??0;
        if(eventCount>12000) fail("Too many attempts. Reduce the number of cases or background triggers.");
        trials.push(row);
      }
    }
  }
  const schedules=summarize(spec,trials,fixed,family),pick=schedules.designs[selected];
  const {verified,complete,states,rules,passed,deadlocks}=pick;
  const verification={ok:verified,complete,states,rules,passed,deadlocks,tolerance};
  const safe=verified && pick.passes===plan.orders;
  const improved=schedules.gains.length>0 && !schedules.regressions.length && !schedules.uncertain.length;
  const reducedTiming=source.timing?reducedExposure(trials,selected):[];
  const confirmed=safe && improved && !reducedTiming.length && request.finer && !schedules.overlap.length;
  const drifts=trials.flatMap(t=>t.candidate===selected && t.pair?.drift!==undefined?[t.pair.drift]:[]);
  const largestDrift=drifts.length?Math.max(...drifts):undefined;
  return {request,spec,candidates:choices,selected,trials,schedules,safe,improved,confirmed,verification,largestDrift,
    ...(reducedTiming.length?{reducedTiming}:{})};
}
