import { z } from "zod";
import type { Assembly } from "../assemble";
import { address, fail } from "../format";
import { type Result, unitOf } from "../evaluate";
import type { StudySpec, Trial } from "../study";

const unit=z.string().max(80);
export const calibrationSchema=z.strictObject({
  timeUnit:unit,
  channels:z.array(z.strictObject({
    path:address,unit,tolerance:z.number().positive().min(1e-12).max(1e15)
  })).min(1).max(8),
  // One rectangular trace per operating condition, in design then
  // validation order. Timestamps use the original simulation clock.
  traces:z.array(z.array(z.array(z.number().min(-1e15).max(1e15)).min(2).max(9)).min(1).max(256)).min(1).max(64)
});
export type Calibration=z.output<typeof calibrationSchema>;
export type Fit={predicted:number[];rmse:number;peak:number;missed:number;worst:number};

export function checkObservations(a:Assembly,spec:StudySpec,designs:number) {
  const c=spec.calibration;
  if(!c) return;
  if(!spec.finer || !spec.paired) fail("Check every fit at both time steps.");
  if(!spec.axes.length || designs<2) fail("Choose at least one parameter value different from the installed version.");
  if(spec.response || spec.synthesis || spec.objective) fail("Fit parameters on a fixed structure. Compare structural changes and other objectives separately.");
  if(c.traces.length!==spec.design.length+spec.validation.length) fail("Provide one trace per operating condition, design first.");
  const {start,stop,dt,unit}=a.book.time;
  if(c.timeUnit!==unit) fail("Time unit must be "+unit+".");
  const paths=new Set<string>();
  for(const sensor of c.channels) {
    const v=a.variables.get(sensor.path);
    if(!v || v.part.kind==="constant" || v.part.kind==="cloud") fail("Select a simulated signal for "+sensor.path+".");
    if(paths.has(sensor.path)) fail("List each signal once.");
    paths.add(sensor.path);
    if(unitOf(a,sensor.path)!==sensor.unit) fail("Check the unit of "+sensor.path+".");
  }
  let training=0,reserved=0;
  for(const [k,batch] of c.traces.entries()) {
    let last=-1;
    for(const row of batch) {
      if(row.length!==1+c.channels.length) fail("Each trace row needs a time and one value for every signal.");
      const step=(row[0]-start)/dt;
      const n=Math.round(step);
      if(!Number.isFinite(step) || Math.abs(step-n)>1e-7 || n<0 || n>Math.round((stop-start)/dt))
        fail("Use recorded times on the model grid, from "+start+" to "+stop+" in steps of "+dt+".");
      if(n<=last) fail("Use strictly increasing, distinct times within each trace.");
      last=n;
    }
    if(k<spec.design.length) training+=batch.length*c.channels.length;
    else reserved+=batch.length*c.channels.length;
  }
  if(training+reserved>2048 || 2*(designs*training+2*reserved)>12000)
    fail("Use at most 2,048 observations and 12,000 predictions across the comparison.");
}

/** Read only the trace assigned to this case. Missing, shifted or
 * non-finite predictions cannot turn into perfect zeros. */
export function matchTrace(row:Trial,result:Result,c:Calibration,trace:number) {
  const {series,times,dt}=result.run;
  const predicted:number[]=[];
  let peak=0,missed=0,worst=0,total=0;
  for(const record of c.traces[trace]) {
    const i=Math.round((record[0]-times[0])/dt);
    if(times[i]===undefined || Math.abs(times[i]-record[0])>Math.abs(dt)*1e-6)
      fail("The simulated and recorded clocks do not align.");
    for(const [k,sensor] of c.channels.entries()) {
      const x=series[sensor.path]?.[i];
      const error=Math.abs((record[k+1]-x)/sensor.tolerance);
      if(!Number.isFinite(error) || error>1e50) fail("Missing or out-of-range prediction for "+sensor.path+".");
      if(error>peak) {peak=error;worst=predicted.length;}
      if(error>1) missed++;
      predicted.push(x);
      total+=error*error;
    }
  }
  row.fit={predicted,rmse:Math.sqrt(total/predicted.length),peak,missed,worst};
  // Count one trace-level acceptance criterion irrespective of the number
  // of samples. A dense sampling interval is not extra independent evidence.
  row.tested++;
  if(!missed) row.passed++;
  else {
    row.complete=false;
    row.cost+=Math.min(1e12,peak-1);
  }
  return row;
}

export function residuals(c:Calibration,fit:Fit,trace:number) {
  return c.traces[trace].flatMap((record,i)=>c.channels.map((sensor,k)=>{
    const prediction=fit.predicted[i*c.channels.length+k],observed=record[k+1];
    const error=observed-prediction,standard=error/sensor.tolerance;
    return {signal:k,time:record[0],observed,prediction,error,standard,ok:Math.abs(standard)<=1};
  }));
}

export function stepMismatch(a:Fit,b:Fit,c:Calibration) {
  const n=c.channels.length;
  let drift=0,index=0;
  for(let i=0;i<a.predicted.length;i++) {
    const gap=Math.abs(a.predicted[i]-b.predicted[i])/c.channels[i%n].tolerance;
    if(gap>drift) {drift=gap;index=i;}
  }
  return {drift,index};
}

/** Normalize only the clock tick and channel ordering. A match signals
 * possible reuse, even when assigned to a different operating condition.
 * This cannot prove independence or detect perturbed data. */
export function traceKeys(c:Calibration,clock:{start:number;dt:number}) {
  const order=c.channels.map(({path},index)=>({path,index})).sort((a,b)=>a.path<b.path?-1:1);
  return c.traces.map(trace=>JSON.stringify([order.map(x=>x.path),trace.map(row=>
    [Math.round((row[0]-clock.start)/clock.dt),...order.map(x=>row[x.index+1])])]));
}

export function repeatedValidation(c:Calibration,clock:{start:number;dt:number},design:number) {
  const keys=traceKeys(c,clock);
  const seen=new Map<string,number>();
  keys.forEach(k=>seen.set(k,(seen.get(k)??0)+1));
  return keys.slice(design).flatMap((k,i)=>seen.get(k)!>1?[i]:[]);
}
