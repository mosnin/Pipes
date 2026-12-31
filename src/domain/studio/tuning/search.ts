import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {applySettings} from "../composition";
import {evaluate,type Result} from "../evaluate";
import {BOUNDS,fail,ModelError} from "../format";
import {releaseId} from "../release";
import {protectionIssue} from "../adjoint/trial";
import {challenges,dimensions,requirements,schema,settingsAt,values,worst,
  type Axis,type Observation,type Requirement} from "./bounds";
import {clamp} from "./direction";
import {model,poll,solve,type Model,type Prediction} from "./local";
import {type Reserved,reserve,verify} from "./validation";

type Point={systems:Assembly[];runs:Result[];position:number[];observations:Observation[]};
export type Attempt={round:number;kind:"model"|"probe"|"joint";deltas:number[];score?:number;
  goal?:number;condition?:number;passed?:number;issue?:string;kept:boolean};
export type Round={round:number;radius:number;before:number;after:number;next:number;predicted?:number;
  ratio?:number;goal:number;condition:number;selected?:number;attempts:number;slopes:number;modeled:number;
  branched:number[];tied:number[];skipped?:string;proof?:Prediction["proof"]};

const score=(point:Point)=>worst(point.observations).score;
const met=(point:Point)=>point.observations.every(v=>v.pass);

function point(base:Assembly,design:Reserved[],position:number[],checks:Requirement[],opening?:Result):Point{
  const systems=[base,...design.map(d=>assemble(applySettings(base,d.changes)))];
  const runs=systems.map((a,i)=>i===0&&opening?opening:evaluate(a));
  const observations=runs.flatMap((r,i)=>values(checks,r,i));
  return {systems,runs,position,observations};
}

function search(source:Assembly,original:Result,axes:Axis[],checks:Requirement[],design:Reserved[],rounds:number,limit:number){
  const initial=point(source,design,axes.map(()=>0),checks,original);
  const cost=design.length+1;
  const attempts:Attempt[]=[],history:Round[]=[];
  const seen=new Set<string>([canonicalJson({})]);
  let current=initial,radius=.5,used=cost,cached:Model|undefined;
  for(let round=1;round<=rounds&&!met(current)&&used+cost<=limit&&radius>=1/4096;round++){
    const start=used,startIndex=attempts.length;
    const before=score(current),previous=current;
    const local:Model=cached??model(current.systems,current.runs,current.observations,checks,axes,limit-used-cost);
    if(!cached)used+=local.slopes;
    cached=local;
    const x=current.position;
    let best:Point|undefined,selected:number|undefined;
    const propose=(step:number[],kind:Attempt["kind"])=>{
      if(used+cost>limit)return;
      const position=x.map((v,j)=>clamp(v+step[j],-axes[j].down/axes[j].scale,axes[j].up/axes[j].scale));
      used+=cost;
      const row:Attempt={round,kind,deltas:[],kept:false};
      try{
        const {changes,deltas}=settingsAt(axes,position);
        row.deltas=deltas;
        const key=canonicalJson(changes);
        if(seen.has(key)){used-=cost;return;}
        seen.add(key);
        const assembly=assemble(applySettings(source,changes));
        const candidate=point(assembly,design,position,checks);
        const {observations}=candidate;
        const high=worst(observations);
        row.goal=high.goal;row.condition=high.condition;row.score=high.score;
        row.passed=observations.filter(v=>v.pass).length;
        for(const [i,run] of candidate.runs.entries()){
          const issue=protectionIssue(initial.runs[i],run);
          if(issue){row.issue=(i?design[i-1].name:"Base")+" · "+issue;break;}
        }
        if(!row.issue&&(!best||high.score<score(best))&&(high.score<before||met(candidate))){
          best=candidate;
          selected=attempts.length;
        }
      }catch(e){
        if(!(e instanceof ModelError))throw e;
        row.issue=e.message;
      }
      attempts.push(row);
    };
    let prediction:Prediction|undefined,skipped=local.skipped;
    try{
      prediction=solve(local,axes,x,radius);
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      skipped=e.message;
    }
    if(prediction&&prediction.predicted<before)propose(prediction.step,"model");
    // A plateau, a tie, or a switch can invalidate every active slope.
    // Check joint and individual changes without repeating a failed point.
    if(!best)for(const step of poll(axes,x,radius)){
      propose(step,step.filter(n=>n!==0).length>1?"joint":"probe");
      if(used+cost>limit)break;
    }
    if(best&&selected!==undefined){
      current=best;
      attempts[selected].kept=true;
      cached=undefined;
    }
    const after=score(current);
    const taken=selected===undefined?undefined:attempts[selected];
    const ratio=taken?.kind==="model"&&prediction&&before>prediction.predicted?
      (before-after)/(before-prediction.predicted):undefined;
    const next=!best?radius/2:ratio===undefined?radius:ratio<.25?radius/2:ratio>.75?Math.min(1,radius*1.6):radius;
    history.push({round,radius,before,after,next,predicted:prediction?.predicted,ratio:Number.isFinite(ratio)?ratio:undefined,
      goal:worst(previous.observations).goal,condition:worst(previous.observations).condition,selected,attempts:attempts.length-startIndex,
      slopes:used-start-cost*(attempts.length-startIndex),modeled:local.slopes,
      branched:local.branched,tied:local.tied,skipped,proof:prediction?.proof});
    radius=next;
  }
  const stop=met(initial)?"initial":met(current)?"met":used+cost>limit?"budget":radius<1/4096?"radius":"rounds";
  return {initial,current,attempts,history,stop,used};
}

export type Tuning=Awaited<ReturnType<typeof tune>>["report"];

export async function tune(a:Assembly,input:unknown){
  const parsed=schema.safeParse(input);
  if(!parsed.success)fail("Select up to 12 settings and give each a nonnegative range with room to move.");
  const s=parsed.data;
  const axes=dimensions(a,s),hold=challenges(a,s,axes);
  const budget=Math.min(BOUNDS.cases,Math.floor(BOUNDS.studyWork/a.work));
  const reserved=reserve(a,hold);
  const limit=budget-reserved;
  if(2*a.work>BOUNDS.samples||limit<2*(1+hold.design.length))
    fail("The current system cannot fit a proposal and all verification cases. Reduce the size of the study.");
  const original=evaluate(a),checks=requirements(a,original,s);
  if(checks.length*2*(1+hold.reserved.length+hold.design.length+(a.book.scenarios?.length??0))>8192)
    fail("Reduce the number of checks or cases for a complete paired replay.");
  const {initial,current,attempts,history,stop,used}=search(a,original,axes,checks,hold.design,s.rounds,limit);
  const source=await releaseId(a.book);
  const frozen=current!==initial?await releaseId(current.systems[0].book):undefined;
  const validation=verify(a,current.systems[0],initial.runs,current.runs,checks,hold);
  const blocked=validation.blocked??(stop==="initial"?"The original readings already meet all requested bounds.":
    !frozen?"No tested move reduced the worst miss while preserving the protected behavior.":undefined);
  const book=frozen&&!blocked&&stop==="met"?current.systems[0].book:undefined;
  const deltas=settingsAt(axes,current.position).deltas;
  const record={edition:"fabric1.tuning.v1",source,request:s,budget,used,reserved,work:a.work,
    axes,checks,initial:initial.observations,final:current.observations,deltas,attempts,history,
    frozen,validation,stop,status:book?"eligible":!validation.blocked&&stop==="initial"?"unchanged":"held",blocked,draft:book?frozen:undefined};
  return {book,report:{...record,expected:"ftn_"+await sha256Hex(canonicalJson(record))}};
}
