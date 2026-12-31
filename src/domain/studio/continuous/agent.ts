import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import {type Assembly} from "../assemble";
import {unitOf} from "../evaluate";
import {fail,identifier} from "../format";
import {releaseId} from "../release";
import {paths,presets} from "./examples";
import {specification,project} from "./model";
import {metrics} from "./metrics";
import {certify} from "./record";
import {play,select,actions} from "./play";

const query=z.strictObject({
  show:z.enum(["cases","outputs","stocks","constants","plan","summary","passes","bounds","windows","points",
    "set","turns","rates","play","series","end","metrics"]).default("summary"),
  plan:specification.optional(),case:identifier.optional(),
  expected:z.string().regex(/^fcont_[0-9a-f]{64}$/).optional(),
  refinements:z.number().int().min(0).max(10).optional(),maxGap:z.number().positive().optional(),
  target:z.number().int().min(0).max(7).optional(),
  driver:z.enum(actions).optional(),scale:z.number().min(0).max(1e9).optional(),detail:z.boolean().optional(),
  observe:z.number().int().min(0).max(7).optional()
});
const local={draft_only:true,external_action_authorized:false};

export async function inspectContinuous(a:Assembly,input:unknown,offset=0,limit=8){
  const q=parse(query,input),{show,expected}=q;
  if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1)
    fail("Use nonnegative offsets and positive page sizes.");
  const page=<T>(list:readonly T[])=>{
    const items=list.slice(offset,offset+Math.min(8,limit)),next=offset+items.length;
    return {total:list.length,items,...(next<list.length?{next}:{})};
  };
  const choices=presets(a);
  if(show==="cases"||show==="stocks"||show==="outputs"||show==="constants"){
    if(Object.keys(q).length!==1)fail("Use the catalog view on its own.");
    const source=await releaseId(a.book);
    if(show==="cases")return {...local,source,...page(choices.map(c=>[c.key,c.label,c.plan.targets.length]))};
    const p=paths(a);
    return {...local,source,...page((show==="stocks"?p.states:p[show]).map(k=>
      show==="constants"?[k,unitOf(a,k),a.controls.get(k)]:[k,unitOf(a,k)]))};
  }
  const driverView=["set","turns","play","series","end"].includes(show);
  const run=["play","series","end"].includes(show);
  if(q.case&&q.plan)fail("Pass a plan or a case, never both.");
  if(q.target!==undefined&&["summary","plan","passes","metrics"].includes(show))fail("This view covers all outputs.");
  if(q.driver!==undefined&&!driverView)fail("Choose a driver for set, turns or forward replay only.");
  if((q.scale!==undefined||q.detail!==undefined)&&!run)fail("Only forward replay accepts a multiplier or extra detail.");
  if(q.observe!==undefined&&show!=="series")fail("Choose an observation for series only.");
  if(offset&&["plan","summary","bounds","play","metrics"].includes(show))fail("Use the first page for this view.");
  const pick=q.case?choices.find(c=>c.key===q.case):choices[0];
  const request=q.plan??pick?.plan;
  if(!request)fail("Choose a listed case or specify the complete plan.");
  if(show==="plan"){
    if(expected||q.refinements!==undefined||q.maxGap!==undefined)fail("Use the initial plan on its own.");
    const m=project(a,request);
    return {...local,source:await releaseId(a.book),plan:m.plan,work:m.work,states:m.states.length,
      channels:m.channelIds,clock:m.clock};
  }
  if(show!=="summary"&&!expected)fail("Supply expected from the continuous summary.");
  const {review:r,receipt}=await certify(a,request,q.refinements,q.maxGap);
  if(expected&&expected!==receipt.expected)fail("The continuous study changed. Recheck its summary.");
  const head={...local,source:receipt.source,expected:receipt.expected};
  if(show==="summary")return {...head,status:r.status,allTime:r.allTime,clock:r.clock,duration:r.plan.duration,
    step:r.step,intervals:r.plan.intervals,passes:receipt.search.passes.length,stop:receipt.search.stop,
    work:receipt.search.total,earliest:r.earliest,outputs:r.checks.map(c=>[c.target.path,c.status,c.allTime,c.firstPossible,c.firstViolation?.i??null])};
  if(show==="metrics")return {...head,packet:metrics(receipt)};
  if(show==="passes")return {...head,...page(receipt.search.passes)};
  const target=q.target??0,c=r.checks[target];
  if(!c)fail("Choose an output index in this study.");
  const id={...head,target,path:c.target.path,unit:c.unit,clock:r.clock,step:r.step};
  if(show==="bounds"){
    const {reserve:b}=c;
    return {...id,status:c.status,allTime:c.allTime,tail:c.tail,limits:c.target,earliest:c.earliest,open:c.open,firstPossible:c.firstPossible,
      firstViolation:c.firstViolation?.i??null,
      minimum:[c.low,c.trough.atMost],maximum:[c.peak.atLeast,c.high],trace:receipt.checks[target].trace,
      inactive:c.inactive,...(b?{scale:{safeThrough:b.safeThrough,failsAbove:b.failsAbove,unrestricted:b.unrestricted,
        failsAtZero:b.failsAtZero,limitingCell:b.limitingCell}}:{})};
  }
  if(show==="rates")return {...id,channels:r.channels,...page(r.plan.rates)};
  if(show==="points")return {...id,...page(c.points)};
  if(show==="windows")return {...id,...page(c.cells)};
  const driver=q.driver??(c.firstViolation?"first":c.target.hi!==undefined?"peak":"trough");
  const inputDriver=select(c,driver);
  const source={...id,driver,side:inputDriver.side,until:inputDriver.i,time:inputDriver.time};
  if(show==="set")return {...source,...page(inputDriver.set)};
  if(show==="turns")return {...source,channels:r.channels,...page(inputDriver.schedule)};
  const replay=play(a,r,{driver,target,scale:q.scale,detail:q.detail});
  const p={...source,step:replay.step,until:replay.i,scale:replay.choice.scale,originalStep:r.step};
  if(show==="end")return {...p,...page(replay.states)};
  if(show==="series"){
    const observe=q.observe??target,reading=replay.readings[observe];
    if(!reading)fail("Choose a recorded observation.");
    return {...p,observe,reading:reading.path,readingUnit:reading.unit,...page(reading.series)};
  }
  return {...p,outputs:replay.readings.map(v=>[v.path,v.low,v.high,v.first])};
}
