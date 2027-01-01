import { z } from "zod";
import { type Assembly, control } from "../assemble";
import { address, identifier, fail, BOUNDS } from "../format";
import { evaluate, type Result, type Settings, unitOf } from "../evaluate";
import { compareSteps } from "../pairs";
import { explore } from "../states";
import { scenario } from "../scenario";
import { studySchema, type Study, trial } from "../study";
import { planner, type Matrix } from "./policy";

const value=z.number().min(-1e15).max(1e15);
const unit=z.string().max(80);
const settings=z.record(address,value).refine(v=>Object.keys(v).length<=16,"Use up to 16 overrides.");
const channel={path:address,unit,at:value};
const test=z.strictObject({...channel,settings:settings.default({}),
  tolerance:z.number().min(1e-12).max(1e15),cost:z.number().int().min(1).max(1_000_000)});

export const decisionSchema=z.strictObject({
  timeUnit:unit,
  worlds:z.array(settings).min(1).max(12),
  actions:z.array(settings).min(1).max(12),
  target:z.strictObject({...channel,min:value,max:value}),
  tests:z.array(test).max(12),
  budget:z.number().int().min(0).max(12_000_000),
  maxDrift:z.number().min(0).max(2).default(.01),
  exercise:identifier.optional(),maxEventShift:z.number().nonnegative().optional()
});
export type DecisionInput=z.input<typeof decisionSchema>;
export type Decision=z.output<typeof decisionSchema>;
type Sensor={path:string;unit:string;at:number};
type Reading={normal?:number;fine?:number;drift?:number;reasons:string[];error?:string};
export type DecisionData={spec:Decision;runs:number;matrix:Matrix;responses:Reading[][];signals:Reading[][]};

export function fromFit(s:Study) {
  if(!s.fit || !s.spec.calibration)fail("Choose a calibration study.");
  if(!s.fit.admissible.length)fail("The design limits exclude every parameter set.");
  if(s.fit.admissible.length>12)fail("Use a study with at most twelve admissible sets. Do not silently discard alternatives.");
  // A later measurement may challenge the entire set. Never preselect by
  // reading the validation rows, or by keeping only the winning candidate.
  return s.fit.admissible.map(id=>s.candidates[id].settings);
}

export function checkDecision(a:Assembly,input:unknown) {
  const parsed=decisionSchema.safeParse(input);
  if(!parsed.success)fail("Decision setup · "+parsed.error.issues.slice(0,3).map(e=>e.path.join(".")+" "+e.message).join(", "));
  const spec=parsed.data;
  const {timeUnit,worlds,actions,target,tests,exercise,maxEventShift}=spec;
  const {start,stop,dt,unit}=a.book.time;
  if(timeUnit!==unit)fail("Time unit must be "+unit+".");
  if(!(target.max>target.min))fail("Give the target a positive width.");
  if(maxEventShift!==undefined&&!exercise)fail("An event shift requires a scenario.");
  const script=exercise?scenario(a,exercise):undefined;
  const runs=worlds.length*(tests.length+actions.length)*2;
  const clock=Math.round((stop-start)/dt)+1;
  const load=clock*(script?1+script.commands.length+script.couplings.length:0);
  if(runs>BOUNDS.cases||runs*1.5*Math.max(a.work,load)>BOUNDS.studyWork||2*a.work>BOUNDS.samples)
    fail("Use fewer models, tests or actions. Keep both time steps within 128 runs and the simulation work limit.");
  for(const sensor of [target,...tests]) {
    const v=a.variables.get(sensor.path);
    if(!v || v.part.kind==="constant" || v.part.kind==="cloud")fail("Choose a computed signal for "+sensor.path+".");
    if(unitOf(a,sensor.path)!==sensor.unit) fail("Check the unit of "+sensor.path+".");
    const tick=(sensor.at-start)/dt,position=Math.round(tick);
    if(!Number.isFinite(tick) || Math.abs(position-tick)>1e-7 || position<0 || position>=clock)
      fail("Choose a sample time on the original model clock.");
  }
  const unknown=new Set(worlds.flatMap(row=>Object.keys(row)));
  for(const set of [...actions,...tests.map(t=>t.settings)]) for(const path of Object.keys(set)) {
    if(unknown.has(path))fail("Keep "+path+" separate from the uncertain parameters.");
  }
  function validate(rows:Settings[],name:string) {
    const keys=new Set<string>();
    for(const row of rows) {
      control(a,row);
      const normalized=Object.keys(row).sort().flatMap(k=>row[k]===a.controls.get(k)?[]:[[k,row[k]]]);
      const key=JSON.stringify(normalized);
      if(keys.has(key)) fail("Use distinct "+name+" after removing default settings.");
      keys.add(key);
    }
  }
  validate(worlds,"models");validate(actions,"actions");
  tests.forEach(t=>control(a,t.settings));
  if(a.network) {
    const proof=explore(a);
    if(!proof.ok || !proof.complete) fail("Resolve protocol checks before planning measurements.");
  }
  return {spec,runs};
}

function dataAt(s:Sensor,result:Result) {
  const {run}=result;
  const i=Math.round((s.at-run.times[0])/run.dt);
  const value=run.series[s.path]?.[i];
  if(!Number.isFinite(value)||Math.abs(value)>1e15||Math.abs(run.times[i]-s.at)>run.dt*1e-6)
    fail("Prediction out of range or missing.");
  return value;
}

/** Pure counterfactuals. Each test starts an independent copy of the
 * system at its original state. No control value is written to a device. */
export function* assessDecision(a:Assembly,input:unknown):Generator<{index:number;total:number},DecisionData> {
  const {spec,runs}=checkDecision(a,input);
  const {target,worlds,actions,tests,exercise,maxEventShift,maxDrift}=spec;
  const pairSpec=studySchema.parse({paired:true,exercise,maxDrift,maxEventShift});
  let index=0;
  function calculate(settings:Settings,sensor:Sensor,scale:number):Reading {
    try {
      const x=evaluate(a,settings,false,false,exercise);
      const y=evaluate(a,settings,true,false,exercise);
      const pair=compareSteps(trial(x),trial(y),pairSpec,maxEventShift??a.book.time.dt);
      const normal=dataAt(sensor,x),fine=dataAt(sensor,y);
      const drift=Math.abs(normal-fine)/scale;
      const reasons:string[]=[...pair.reasons];
      if(drift>maxDrift)reasons.push("signal");
      return {normal,fine,drift,reasons};
    } catch(e) {
      return {reasons:["calculation"],error:e instanceof Error?e.message:"Could not simulate."};
    }
  }
  const signals:Reading[][]=[],responses:Reading[][]=[];
  const matrix:Matrix={actions:[],probes:tests.map(t=>({cost:t.cost,bands:[]}))};
  for(const world of worlds) {
    const values:Reading[]=[],samples:Reading[]=[];
    let mask=0;
    for(const [k,action] of actions.entries()){
      const result=calculate({...world,...action},target,(target.max-target.min)/2);
      if(result.normal!==undefined && (Math.min(result.normal,result.fine!)<target.min ||
           Math.max(result.normal,result.fine!)>target.max))result.reasons.push("target");
      if(!result.reasons.length)mask|=1<<k;
      values.push(result);
      index+=2;yield {index,total:runs};
    }
    matrix.actions.push(mask);
    responses.push(values);
    for(const [k,test] of tests.entries()) {
      const result=calculate({...world,...test.settings},test,test.tolerance);
      const {normal:x,fine:y}=result;
      const range=matrix.probes[k].bands;
      if(result.reasons.length || x===undefined || y===undefined)range.push(null);
      else {
        // Budget for another step difference beyond both predictions.
        // This empirical allowance avoids false precision at sensor limits.
        // It is not a certified error bound for arbitrary model dynamics.
        const pad=Math.abs(x-y)+8*Number.EPSILON*(Math.max(Math.abs(x),Math.abs(y))+test.tolerance);
        range.push({low:Math.min(x,y)-test.tolerance-pad,high:Math.max(x,y)+test.tolerance+pad});
      }
      samples.push(result);
      index+=2;yield {index,total:runs};
    }
    signals.push(samples);
  }
  return {spec,runs,matrix,responses,signals};
}

export function decision(a:Assembly,input:unknown) {
  const run=assessDecision(a,input);
  let next=run.next();
  while(!next.done)next=run.next();
  return next.value;
}

export function analyzeDecision(data:DecisionData) {
  return {...data,policy:planner(data.matrix)};
}
export type Analysis=ReturnType<typeof analyzeDecision>;
