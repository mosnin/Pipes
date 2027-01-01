import type {Assembly} from "../assemble";
import {adaptiveSchema,fail,type Adaptive} from "../format";
import {inherited,declared} from "../invariance/declarations";
import {compileLimits,type Model,type Limits} from "../invariance/model";
import {checkModel} from "../invariance/solve";
import {decimal,Q} from "../invariance/fraction";

export const format="fabric1.measurement-policy.v1";
export const two=decimal(2);
export const maximum={states:4096,visits:60000,cuts:10} as const;
export type Sensor={
  path:string;name:string;unit:string;cost:number;error:Q;drift:Q;radius:Q;
  lo:Q;hi:Q;cuts:Q[];
};
// Indices of the last strict lower and inclusive upper threshold on a
// *single* cached reading. Sentinels -1 and cuts.length mean no such test.
export type Band=readonly [number,number];
export type RangePair={lo:Q;hi:Q};
export type Split={i:number;k:number;left:Band[];right:Band[];cost:number};
const min=(a:Q,b:Q)=>a.cmp(b)<=0?a:b;
const max=(a:Q,b:Q)=>a.cmp(b)>=0?a:b;

export function prepare(a:Assembly,input?:unknown,spec?:Limits){
  if(spec&&declared(a))fail("Use the mounted operating limits. Change a declaration before testing a different range.");
  const limits=declared(a)?inherited(a).spec:spec??fail("Declare operating limits or provide a temporary specification.");
  const model=compileLimits(a,limits);
  if(!model.knob)fail("Select one shared setting under Operating limits.");
  const parsed=adaptiveSchema.safeParse(input??a.book.adaptive);
  if(!parsed.success)fail("Check the measurement plan. "+parsed.error.issues.slice(0,2).map(t=>t.path.join(".")+" "+t.message).join(" / "));
  const design=parsed.data;
  const horizon=decimal(design.horizon);
  if(design.sensors.reduce((n,s)=>n+s.cuts.length,0)>maximum.cuts)fail("Use at most ten thresholds across all measured inputs.");
  const seen=new Set<string>();
  const sensors:Sensor[]=design.sensors.map(s=>{
    const {path,cost}=s;
    const axis=model.axes.get(path);
    if(!axis||axis.kind!=="input")fail("Only independent inputs can be measured. Check "+path+".");
    if(seen.has(path))fail("Put all thresholds for "+path+" on the same sensor.");
    seen.add(path);
    const {lo,hi,name,unit}=axis;
    const error=decimal(s.error),drift=decimal(s.drift),cuts=s.cuts.map(decimal);
    const radius=error.plus(drift.times(horizon));
    if(cuts.some((q,i)=>q.cmp(lo)<=0||q.cmp(hi)>=0||i>0&&q.cmp(cuts[i-1])<=0))
      fail("Use increasing thresholds strictly inside the declared range of "+path+".");
    return {path,cost,lo,hi,name,unit,error,drift,cuts,radius};
  });
  const bands:Band[]=sensors.map(s=>[-1,s.cuts.length]);
  const setting=model.axes.get(model.knob)!;
  return {model,sensors,bands,setting,horizon,design,tolerance:decimal(design.tolerance)};
}
export type Study=ReturnType<typeof prepare>;

export function trueRange(s:Sensor,[lower,upper]:Band):RangePair{
  return {lo:lower<0?s.lo:max(s.lo,s.cuts[lower].minus(s.radius)),
    hi:upper===s.cuts.length?s.hi:min(s.hi,s.cuts[upper].plus(s.radius))};
}

export function children(sensors:Sensor[],bands:Band[]){
  const options:Split[]=[];
  for(const [i,s] of sensors.entries()){
    const [l,h]=bands[i];
    const range=trueRange(s,bands[i]);
    const cost=l<0&&h===s.cuts.length?s.cost:0;
    for(let k=l+1;k<h;k++){
      // If either child's closed true box is identical to its parent,
      // follow that child's subtree instead. Both the worst acquisition
      // cost and depth can only improve by dropping this test.
      if(s.cuts[k].plus(s.radius).cmp(range.hi)>=0||s.cuts[k].minus(s.radius).cmp(range.lo)<=0)continue;
      const left=bands.slice(),right=bands.slice();
      left[i]=[l,k];right[i]=[k,h];
      options.push({i,k,left,right,cost});
    }
  }
  return options;
}

export function restricted(model:Model,sensors:Sensor[],bands:Band[]):Model{
  const box=new Map(model.box),axes=new Map(model.axes);
  for(const [i,s] of sensors.entries()){
    const {lo,hi}=trueRange(s,bands[i]);
    box.set(s.path,[lo,hi]);
    axes.set(s.path,{...axes.get(s.path)!,lo,hi});
  }
  return {...model,box,axes};
}
export function limitsIn(study:Study,bands:Band[]){
  const {model,sensors,tolerance}=study;
  const result=checkModel(restricted(model,sensors,bands));
  const {lo,hi,contradictions,lower,upper}=result.window!;
  const min=lo.plus(tolerance),max=hi.minus(tolerance);
  const possible=!contradictions.length&&min.cmp(max)<=0;
  const room=hi.minus(lo).over(two);
  return {possible,lo,hi,min,max,lower,upper,contradictions,room,
    ...(possible?{command:lo.plus(hi).over(two)}:{})};
}
export type Cell=ReturnType<typeof limitsIn>;
export function standardDesign(a:Assembly):Adaptive{
  const inputs=declared(a)?inherited(a).spec.inputs:[];
  return {horizon:0,tolerance:0,depth:3,sensors:inputs.slice(0,6).map(({path,lo,hi})=>({
    path,cuts:[Number((lo/2+hi/2).toPrecision(12))],cost:1,error:0,drift:0
  })).filter(s=>inputs.some(t=>t.path===s.path&&s.cuts[0]>t.lo&&s.cuts[0]<t.hi))};
}
