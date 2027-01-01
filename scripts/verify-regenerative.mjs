// Offline design study. Keep stdout machine-readable. Use --all for raw cases.
// This experiment intentionally exceeds the interactive work limit. The
// controller, event clock and acceptance criteria stay fixed for every design.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const get=path=>load("@/domain/"+path);
const {assemble}=get('studio/assemble'),{example}=get('studio/examples/index'),{evaluate}=get('studio/evaluate');const a=assemble(example('standby'));

const design=[[.53,2.25],[.53,4],[.6,3.5],[.64,3],[.68,4],[.72,2.75],[.72,4]];
const validation=[.545,.575,.625,.665,.705].flatMap(r=>[2.4,2.92,3.42,3.91].map(l=>[r,l]));
const reference=[.53,.56,.60,.64,.68,.72].flatMap(r=>[2.25,2.75,3.25,3.75,4].map(l=>[r,l]));
const grid=[.5,.68,.84,1].flatMap(kp=>[.8,1.1,1.4,1.7].flatMap(ki=>[120,180,240].map(capacity=>({
  "control.regulator.kp":kp,"control.regulator.ki":ki,"reserve.cooling.pack.coil.capacity":capacity
}))));
const schedule="recurring";
const index=a.goals.findIndex(s=>s.name==="Tracking error" && s.scope==="");
const result=(parameters,[r,l],finer=false)=>{
 const x=evaluate(a,{"primary.motor.armature.r":r,"shaft.load":l,...parameters},finer,false,schedule);
 const peak=Math.max(...["primary","reserve"].map(k=>x.run.series[k+".motor.armature.current"].reduce((p,v)=>Math.max(p,Math.abs(v)),0)));
 const tracking=x.readings[index].value;
 const failures=x.readings.filter(m=>m.pass===false).map(m=>m.name);
 if(peak>56)failures.push("absolute current");
 if(!x.events.ok)failures.push("command");
 if(x.negatives.length)failures.push("negative");
 const stops=x.events.attempts.filter(c=>c.event==="disconnect" && c.result==="fired").length;
 return {tracking,peak,failures,stops,loss:x.readings.find(y=>y.name==="Combined copper loss").value};
};
const screen=(parameters,id)=>{
 const rows=design.map(pt=>result(parameters,pt));
 return {id,parameters,passed:rows.filter(x=>!x.failures.length).length,
 failures:rows.reduce((p,v)=>p+v.failures.length,0),
 stops:rows.reduce((p,v)=>p+v.stops,0),worst:Math.max(...rows.map(x=>x.tracking)),
 peak:Math.max(...rows.map(x=>x.peak)),loss:Math.max(...rows.map(x=>x.loss))};
};
const rank=(a,b)=>b.passed-a.passed||a.failures-b.failures||a.stops-b.stops||a.worst-b.worst||a.loss-b.loss||a.id-b.id;

const models = [.5, .8, 1.1, 1.4].flatMap(kp=>[.8,1.3,1.9].flatMap(ki=>[.025,.04,.055].map(l=>({
 "control.regulator.kp":kp,"control.regulator.ki":ki,"reserve.cooling.pack.coil.capacity":240,
 "primary.motor.armature.l":l,"reserve.motor.armature.l":l
}))));

const round=v=>Number(v.toPrecision(7));
function pair(a,scenario,[r,l],extra={}) {
  const available=1;
  const metric=s=>a.goals.findIndex(x=>x.name===s && x.scope==="");
  const controls={"primary.motor.armature.r":r,"shaft.load":l,available,...extra};
  const m=evaluate(a,controls,false,false,scenario),f=evaluate(a,controls,true,false,scenario);
  const x=m.events.attempts,y=f.events.attempts;
  const same=x.length===y.length && x.every(({command,result},i)=>command===y[i].command && result===y[i].result);
  const shift=same ? Math.max(0,...x.map((t,i)=>Math.abs(y[i].time-t.time))) : null;
  const drift=Math.max(...m.readings.map(({value},i)=>{
    const v=f.readings[i].value;
    return Math.abs(value-v)/Math.max(1e-12,Math.abs(value),Math.abs(v));
  }));
  const failed=new Set();
  for (const row of [m,f]) {
    if (row.events.missed.length) failed.add("command");
    if (row.events.violations.length) failed.add("forbidden mode");
    if (row.negatives.length) failed.add("negative stock");
    for (const reading of row.readings) if (reading.pass===false) failed.add(reading.name);
  }
  if (!same || shift>a.book.time.dt+1e-10) failed.add("timing or order");
  if (drift>.01) failed.add("numerical drift");
  const magnitude=Math.max(...[m,f].flatMap(u=>["primary","reserve"].map(k=>
    u.run.series[k+".motor.armature.current"].reduce((p,v)=>Math.max(p,Math.abs(v)),0))));
  if (magnitude>56) failed.add("absolute current");
  const read=key=>round(m.readings[metric(key)].value);
  return {r,l,pass:!failed.size,failed:[...failed],shift:shift===null?null:round(shift),drift:round(drift),
    calls:x.filter(item=>item.event==="trip" && item.result==="fired").length,stops:x.filter(item=>item.event==="disconnect" && item.result==="fired").length,
    peakMagnitude:round(magnitude),tracking:read("Tracking error"),loss:read("Combined copper loss")};
}
function stats(cases) {
  const failures={};
  for (const t of cases) for (const key of t.failed) failures[key]=(failures[key]??0)+1;
  return {tested:cases.length,passed:cases.filter(t=>t.pass).length,failures,
    minTrips:Math.min(...cases.map(t=>t.calls)),maxTrips:Math.max(...cases.map(t=>t.calls)),reserveFaults:cases.filter(t=>t.stops>0).length,
    highestMagnitude:Math.max(...cases.map(t=>t.peakMagnitude)),highestTrackingError:Math.max(...cases.map(t=>t.tracking)),
    firstMiss:cases.find(t=>!t.pass)};
}

const shortlist = [.75,.85,1].flatMap(kp=>[1.15,1.3,1.5].flatMap(ki=>[.03,.035,.04,.045].map(l=>({
  "control.regulator.kp":kp,"control.regulator.ki":ki,"reserve.cooling.pack.coil.capacity":240,
  "primary.motor.armature.l":l,"reserve.motor.armature.l":l,reverse:1
}))));
const newValidation=Array.from({length:29},(_,i)=>[+(.53+.19*(i+.5)/29).toFixed(6),+(2.25+1.75*((i*11)%29+.5)/29).toFixed(6)]);
const choose=(a,b)=>b.passed-a.passed || a.faults-b.faults || a.reserveFaults-b.reserveFaults ||
 a.highestTrackingError-b.highestTrackingError || a.loss-b.loss || a.id-b.id;
function rate(model,parameters,id) {
 const cases=design.map(pt=>pair(model,"recurring",pt,parameters));
 return {id,parameters,...stats(cases),faults:cases.reduce((p,v)=>p+v.failed.length,0),
   loss:Math.max(...cases.map(c=>c.loss))};
}

function report(first,second,initial,paired,final) {
  const brief=({sections,...r})=>({...r,sections:sections.map(s=>({id:s.id,...Object.fromEntries(
    ["original","retuned","reverse"].map(k=>{
      const {cases,...facts}=s[k];
      return [k,{...facts,...(s.id==="newValidation" ? {misses:cases.filter(s=>!s.pass)} : {})}];
    }))}))});
  const trials=first.scores.length*design.length+second.scores.length*design.length+
    paired.shortlist.length*design.length*2+
    [initial,final].reduce((sum,s)=>sum+s.sections.reduce((n,part)=>n+part.original.tested*6,0),0);
  const digest=obj=>createHash("sha256").update(JSON.stringify(obj)).digest("hex");
  assert.equal(trials,1950);
  assert.deepEqual([first.scores[0].id,second.scores[0].id,paired.shortlist[0].id],[5,60,28]);
  assert.deepEqual(final.sections.map(p=>p.reverse.passed),[26,7,25,18]);
  assert.equal(new Set([...newValidation,...design,...validation].map(JSON.stringify)).size,56);
  assert(newValidation.every(v=>!reference.some(r=>r[0]===v[0] && r[1]===v[1])));
  return {
    integrations:trials, protocol:"recurring", sample:.025, steps:[.025,.0125], maxEventShift:.025,
    maximumDrift:.01, peakAmps:56, design, validation, reference, newValidation,
    note:"Only newValidation was reserved for the last search. Reference repeats several design points. Integrations include repeats.",
    first:{choices:first.scores.length,top:first.scores[0],digest:digest(first)},
    second:{choices:second.scores.length,top:second.scores[0],digest:digest(second)},
    initial:{...brief(initial),digest:digest(initial)},
    paired:{choices:paired.shortlist.length,top:paired.shortlist[0],digest:digest(paired)},
    final:{...brief(final),digest:digest(final)}
  };
}

const {releaseId}=get("studio/release");
const {applySettings}=get("studio/composition");
const {explore}=get("studio/states");
async function campaign(tuned,groups) {

  const modified=assemble(applySettings(tuned,{reverse:1}));

  const g=explore(modified);
  if (!g.complete || !g.ok) throw new Error("Check protocol");
  const results={rules:g.findings.length,states:g.nodes.length,sections:[]};
  for(const [group,points] of Object.entries(groups)) {
   const summary={id:group};
   for(const [name,model] of Object.entries({original:a,retuned:tuned,reverse:modified})) {
     const cases=points.map(p=>pair(model,"recurring",p));
     const report=stats(cases);
     console.error(group,name,report.passed+"/"+points.length);
     summary[name]={version:await releaseId(model.book),...report,cases};
   }
   results.sections.push(summary);
  }
  return results;
}

console.error("Screening the original design");
const first={design,validation,scores:grid.map(screen).sort(rank)};
const second={design,validation,scores:models.map((p,i)=>screen(p,i+grid.length)).sort(rank)};
const finalModel=assemble(example("regen"));
const earlier=assemble(applySettings(finalModel,second.scores[0].parameters));
const initial=await campaign(earlier,{design,validation,reference});
console.error("Comparing both steps");
const paired={shortlist:shortlist.map((p,i)=>rate(earlier,p,i)).sort(choose),design,newValidation};
const winner=paired.shortlist[0].parameters;
for(const [key,v] of Object.entries(winner)) if(key!=="reverse") assert.equal(finalModel.controls.get(key),v);
const final=await campaign(finalModel,{newValidation,design,reference,validation});
const summary=report(first,second,initial,paired,final);
console.log(JSON.stringify(process.argv.includes("--all") ? {first,second,initial,paired,final,summary} : summary,null,2));
