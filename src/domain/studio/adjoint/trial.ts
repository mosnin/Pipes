import {assemble,type Assembly,type Goal} from "../assemble";
import {applySettings,sameContent} from "../composition";
import {evaluate,measure,type Result} from "../evaluate";
import {type Book,fail,ModelError} from "../format";
import {offsets} from "./probe";
import {type Choice,finite} from "./selection";

function events(r:Pick<Result,"events">){
  return r.events?.attempts.map(e=>[e.command,e.event,e.step,e.result])??[];
}
export function protectionIssue(left:Pick<Result,"timing"|"events">,right:Result){
  const timing=(right.timing??[]).filter(x=>x.status!=="pass");
  const exposure=(left.timing??[]).find((r,i)=>r.counts.some((count,j)=>
    count>(right.timing?.[i].counts[j]??0)));
  const demand=right.demands.find(d=>!d.fits||d.declared<d.shares.length);
  return timing[0]?"Review timing on "+timing[0].path+".":
    exposure?"Fewer timing triggers on "+exposure.path+".":
    demand?"Check resource coverage on "+demand.name+".":
    right.negatives[0]?"A protected stock became negative at "+right.negatives[0].path+".":
    right.events&&!right.events.ok?"A scenario requirement failed.":
    !sameContent(events(left),events(right))?"The change alters the event sequence.":undefined;
}
function compare(a:Assembly,goal:Goal,left:Result,right:Result,name:string,fine:boolean){
  const misses=right.readings.filter(x=>x.pass===false);
  const findings=right.readings.flatMap((r,i)=>{
    const previous=left.readings[i];
    if(previous.pass!==false&&r.pass!==false)return [];
    const status=r.pass===false?(previous.pass===false?"miss":"lost"):"met";
    return [{goal:i,status,unit:r.unit,before:previous.value,after:r.value}];
  });
  const lost=findings.filter(x=>x.status==="lost").length;
  const met=findings.filter(x=>x.status==="met").length;
  const issue=misses[0]?"Missed "+misses[0].name+" ("+misses[0].variable+").":protectionIssue(left,right);
  return {name,fine,before:measure(a,left.run,goal).value,after:measure(a,right.run,goal).value,
    findings,lost,met,passed:right.passed,tested:right.tested,previous:left.passed,attempts:right.events?.attempts.length??0,
    ...(issue?{issue}:{})};
}
export type Case=ReturnType<typeof compare>;
export type Trial={planned:number;change:number;forecast:number;cases:Case[];blocked?:string};

export function proposal(a:Assembly,goal:Goal,sel:Choice,delta:number,coarse:Result,fine:Result|undefined,room:boolean){
  const value=measure(a,coarse.run,goal).value;
  const trial:Trial={planned:2*(1+(a.book.scenarios?.length??0)),change:delta,forecast:finite(value+sel.summary.slope*delta),cases:[]};
  let book:Book|undefined;
  try{
    if(!room||!fine)fail("There is not enough room for the proposed setting, every saved scenario and the second clock.");
    const draft=assemble(applySettings(a,offsets(sel,delta)));
    for(const id of [undefined,...(a.book.scenarios??[]).map(x=>x.id)]){
      for(const refined of [false,true]){
        const before=id?evaluate(a,{},refined,false,id):refined?fine:coarse;
        const after=evaluate(draft,{},refined,false,id);
        trial.cases.push(compare(a,goal,before,after,id??"Base",refined));
      }
    }
    const first=trial.cases.find(c=>c.issue);
    if(first)trial.blocked=first.name+(first.fine?" at half step":" at original step")+" · "+first.issue;
    else book=draft.book;
  }catch(e){
    if(!(e instanceof ModelError))throw e;
    trial.blocked=e.message;
  }
  return {trial,book};
}
