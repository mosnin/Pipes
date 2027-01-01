import type { Assembly } from "../assemble";
import type { Study, StudyInput } from "../study";
import type { ScheduleSpec } from "./family";

export function burstOrders():ScheduleSpec {
  const east=["language","vision","planning"].map(k=>"east."+k+".served");
  const west=east.map(k=>k.replace("east.","west."));
  const shared={cycle:[...east,...west],preference:"preserve" as const,
    counter:{event:"east.grant_language",also:["west.grant_language"],mode:"saturate" as const,values:5}};
  const local={cycle:east.flatMap((k,i)=>[k,west[i]]),preference:"direct" as const,
    counter:{definition:"lab",event:"grant_language",mode:"saturate" as const,values:5}};
  return {lanes:[{source:"mirror",batch:3},{source:"twelve",batch:3}],slots:6,cadence:1,prefix:[],
    required:["handover","west","solo","ten","twelve","mirror"],reference:local,candidate:shared};
}

/** Carry the exact choices forward. Moving a schedule to the required
 * set does not by itself show that any design will meet it. */
export function repeating(data:Study,id:string):StudyInput|undefined {
  const request=data.request,s=request?.schedules;
  if(!request || !s?.candidate || (s.required?.length??0)>=8) return;
  return {schedules:{...s,required:[...s.required??[],id]},finer:request.finer,maxDrift:request.maxDrift,
    ...(request.maxEventShift!==undefined?{maxEventShift:request.maxEventShift}:{})};
}

export function timedStreams(a:Assembly) {
  return (a.book.scenarios??[]).filter(t=>t.commands.length && t.commands.every(c=>"at" in c));
}

export function pressOrders():ScheduleSpec {
  return {lanes:[{source:"together",batch:8},{source:"apart",batch:8}],ambient:"feeders",slots:4,cadence:2,prefix:[],
    candidate:{rule:"pair",preference:"preserve"}};
}

/** A starting point only. A user can edit the streams or the full plan
 * before launching. Carry across the exact policy under inspection. */
export function startingOrders(a:Assembly,policy?:ScheduleSpec["candidate"],required?:string[]):StudyInput {
  const timed=timedStreams(a),ids=new Set(timed.map(s=>s.id));
  const peak=a.book.root==="fleet" && ids.has("mirror") && ids.has("twelve");
  const streams=timed.slice(0,2);
  const period=streams[0]?.period??a.book.time.dt;
  const slots=Math.min(6,...streams.map(s=>s.commands.length));
  const width=Math.floor((a.book.time.stop-a.book.time.start)/period/slots+1e-8);
  const line=a.book.root==="line" && ids.has("together") && ids.has("apart") && a.book.scenarios?.some(t=>t.id==="feeders");
  const base:ScheduleSpec=peak?burstOrders():line?pressOrders():{
    lanes:streams.map(t=>({source:t.id,batch:1})),slots,prefix:[],cadence:Number((Math.max(width,1)*period).toPrecision(13))
  };
  if(!policy) return {schedules:base,finer:!!line};
  return {schedules:{...base,required:required?.length?required:undefined,
    candidate:policy,reference:undefined}};
}
