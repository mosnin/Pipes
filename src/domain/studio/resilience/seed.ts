import type { Assembly } from "../assemble";
import type { ResponseReport } from "../response/run";
import type { Report } from "../evaluate";
import { chooseChannel, defaultResponse } from "../response/spec";
import type { Resilience } from "./spec";
import { studySchema, resiliencePlan, type StudyInput, type StudySpec } from "../study";

const sites=["market.store","market.depot","sourcing.factory","sourcing.supplier"];
// The four-site reference direction is the leading right singular vector
// of the analytic cascade on day 4.775, rounded to eight decimal places.
const reference=[.94243080,.32574460,.07509750,.00866112];

export function supplyPlan(a:Assembly, report?:ResponseReport):StudyInput {
  const sources=sites.map(site=>chooseChannel(a,site+".orders",10));
  const delta=sources.map((c,i)=>c.scale*(report?.pattern[i]??reference[i]));
  return {
    axes:[{path:sites[0]+".gain",values:[3,1.35]},
      {path:sites[1]+".gain",values:[1.35]},
      {path:sites[2]+".gain",values:[3,1.65]}],
    paired:true, finer:true, maxDrift:.01,
    design:[{},{},{}], validation:[{},{}],
    resilience:{timeUnit:"day", at:2, recoverBy:12,dwell:1,sources,
      outputs:sources.map(x=>({...x,target:100})),limit:2,band:.1,priority:"change",
      design:[[0,0,0,0],delta,delta.map(x=>-x)],validation:[[0,8,6,0],[0,-8,-6,0]],
      challenge:{condition:0,rounds:2,probe:.05,tolerance:.02}}
  };
}

export type SearchInput=StudySpec & {resilience:Resilience};
export function parseSearch(input:unknown) {
  const spec=studySchema.parse(input);
  if(!spec.resilience) throw new Error("Choose a resilience request.");
  return spec as SearchInput;
}

export function initialSearch(a:Assembly, report?:Report, live?:ResponseReport, exercise?:string) {
  const s=live?.plan.spec??defaultResponse(a,exercise);
  const {start,stop,dt,unit:timeUnit}=a.book.time;
  if (!s.inputs.length || stop-start < 2*dt-1e-9*dt) return;
  const site=a.book.root==="supply" && start===0 && stop===16 && dt===.05 && timeUnit==="day" &&
    sites.every((p,i)=>s.inputs[i]?.path===p+".orders" && s.inputs[i].scale===10 &&
      s.outputs[i]?.path===p+".orders" && s.outputs[i].scale===10 && a.controls.has(p+".gain") &&
      a.controls.get(p+".target")===100) && s.inputs.length===4 && s.outputs.length===4 &&
      s.at===2 && !s.exercise && Object.keys(s.settings).length===0;
  const preset=site?supplyPlan(a,live):undefined;
  if(preset && !live) return parseSearch(preset);
  const sources=s.inputs;
  const zero=sources.map(()=>0);
  const vector=sources.map(({scale},i)=>(live?.pattern[i]??Number(i===0))*scale);
  const design=[zero,vector,vector.map(x=>-x)];
  // Reserve a mix outside the coordinate probes. Never move a holdout
  // automatically after the learner has already seen the test results.
  const validation:number[][]=[];
  if (sources.length>1) {
    const x=site?1:0;
    const same=vector.every((v,i)=>i===x || i===x+1 || v===0) &&
      Math.abs(vector[x]*.6/sources[x].scale - vector[x+1]*.8/sources[x+1].scale)<1e-8;
    const mix=sources.map(({scale},i)=>i===x ? .8*scale:i===x+1?(same?-.6:.6)*scale:0);
    validation.push(mix,mix.map(v=>-v));
  }
  const at=live?s.at:Math.min(s.at,stop-2*dt);
  const shock=Math.round((at-start)/dt);
  const dwell=live?s.dwell:Math.min(s.dwell,stop-at-dt);
  const end=Math.max(shock+1,Math.floor((stop-dwell-start)/dt+1e-8));
  const recoverBy=site?12:start+dt*Math.max(shock+1,Math.min(end,Math.round((stop-start)/dt*.8)));
  const available=[...a.controls].filter(([k])=>!Object.hasOwn(s.settings,k));
  const first=available.find(([,x])=>x!==0)??available[0];
  const axes=preset?.axes??(first?[{path:first[0],values:[Number((first[1]*.9).toPrecision(6))||1]}]:[]);
  const spec=parseSearch({
    axes,exercise:s.exercise,
    design:design.map(()=>({...s.settings})),validation:validation.map(()=>({...s.settings})),
    resilience:{timeUnit,at,recoverBy,dwell,sources,
      outputs:s.outputs.map((c,i)=>({...c,target:site?100:live?.originals[i][0]??report?.run.series[c.path]?.[shock]??0})),
      priority:"change",limit:s.limit,band:s.band,design,validation,
      challenge:{rounds:2,condition:0,probe:s.probe,tolerance:s.tolerance}}
  });
  if(!site) {
    for(const rounds of [2,1,0]) {
      if(rounds) spec.resilience.challenge!.rounds=rounds;
      else delete spec.resilience.challenge;
      try {resiliencePlan(a,spec);break;} catch { /* keep a valid editable shape for the cost warning */ }
    }
  }
  return spec;
}
