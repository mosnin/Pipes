import type {Assembly} from "../assemble";
import {evaluate,type Result,type Settings} from "../evaluate";
import {ModelError} from "../format";
import {protectionIssue} from "../adjoint/trial";
import {type Requirement,values,worst} from "./bounds";

export type Reserved={name:string;changes:Settings};
export type Cases={design:Reserved[];reserved:Reserved[]};
type Series={kind:"base"|"design"|"scenario"|"reserved";name:string;inputs:Settings;id?:string};
function plans(a:Assembly,hold:Cases):Series[]{
  return [{kind:"base",name:"Base",inputs:{}},
    ...hold.design.map(x=>({kind:"design" as const,name:x.name,inputs:x.changes})),
    ...(a.book.scenarios??[]).map(x=>({kind:"scenario" as const,name:x.id,inputs:{},id:x.id})),
    ...hold.reserved.map(x=>({kind:"reserved" as const,name:x.name,inputs:x.changes}))];
}
/** Opening and selected runs are already paid for by the search.
 * Each additional case needs both designs at 1x and 2x resolution. */
export function reserve(a:Assembly,hold:Cases){
  return 4+6*(plans(a,hold).length-1);
}

export type Case={kind:Series["kind"];name:string;fine:boolean;issue?:string;worst?:number;score?:number;
  before?:number;passed?:number;lost?:number;met?:number;events?:number};
export type Finding={case:number;goal:number;before:number;after:number;status:"met"|"lost"|"miss"|"kept"};

/** Called once, after the settings are frozen. Coarse design input checks
 * here use solver overrides as a cross-check against the installed
 * copy used to compute gradients. The additional settings and fine grid
 * are withheld from selection, including all tie breaks. */
export function verify(a:Assembly,candidate:Assembly,original:Result[],selected:Result[],checks:Requirement[],hold:Cases){
  const cases:Case[]=[],findings:Finding[]=[];
  for(const plan of plans(a,hold))for(const fine of [false,true]){
    const {kind,name,inputs,id}=plan;
    const index=cases.length;
    try{
      const reuse=!fine&&kind==="base";
      const left=reuse?original[0]:evaluate(a,inputs,fine,false,id);
      const right=reuse?selected[0]:evaluate(candidate,inputs,fine,false,id);
      const before=values(checks,left),after=values(checks,right),high=worst(after);
      const first=after.findIndex(v=>!v.pass);
      const mismatch=kind==="design"&&!fine&&(left.readings.some((v,j)=>v.value!==original[index/2].readings[j].value)||
        right.readings.some((v,j)=>v.value!==selected[index/2].readings[j].value));
      const reason=mismatch?"Installed settings and override replay disagree.":protectionIssue(left,right);
      const issue=reason??(first<0?undefined:"Missed "+checks[first].name+" ("+checks[first].path+").");
      let met=0,lost=0;
      for(const [j,y] of after.entries()){
        const x=before[j];
        const status=x.pass?(y.pass?"kept":"lost"):(y.pass?"met":"miss");
        if(status==="met")met++;
        if(status==="lost")lost++;
        findings.push({case:index,goal:x.goal,before:x.value,after:y.value,status});
      }
      cases.push({kind,name,fine,issue,worst:high.goal,score:high.score,lost,met,
        before:before.filter(x=>x.pass).length,passed:after.filter(x=>x.pass).length,
        events:right.events?.attempts.length??0});
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      cases.push({kind,name,fine,issue:e.message});
    }
  }
  const first=cases.find(v=>v.issue);
  const blocked=first?first.name+" · "+(first.fine?"Half step":"Original step")+" · "+first.issue:undefined;
  return {cases,findings,blocked};
}
