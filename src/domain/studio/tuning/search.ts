import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {applySettings} from "../composition";
import {evaluate,type Result} from "../evaluate";
import {BOUNDS,fail,ModelError} from "../format";
import {releaseId} from "../release";
import {protectionIssue} from "../adjoint/trial";
import {challenges,dimensions,limits,requirements,schema,settingsAt,values,worst,
  type Axis,type Spec,type Observation,type Requirement} from "./bounds";
import {clamp} from "./direction";
import {model,poll,solve,type Model,type Prediction} from "./local";
import {type Reserved,type Cases,originals,reserve,verify} from "./validation";
import {product,challenge,type Exchange,type Trial} from "./exchange";
import {feedback,type Guard} from "./feedback";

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

function search(source:Assembly,original:Result,axes:Axis[],checks:Requirement[],design:Reserved[],rounds:number,limit:number,guard?:Guard){
  const initial=point(source,design,axes.map(()=>0),checks,original);
  const cost=design.length+1;
  const attempts:Attempt[]=[],history:Round[]=[];
  const seen=new Set<string>([canonicalJson({})]);
  // When the measurements already pass, requiring decay can still
  // trigger a search. Once a stable point is accepted, every later
  // replacement must also be stable.
  const unstable=guard?.reject(initial.systems);
  const complete=(v:Point)=>met(v)&&(v!==initial||!unstable);
  let current=initial,radius=.5,used=cost,cached:Model|undefined;
  for(let round=1;round<=rounds&&!complete(current)&&used+cost<=limit&&radius>=1/4096;round++){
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
          const failure=guard?.reject(candidate.systems);
          if(failure)row.issue="Feedback · "+failure;
          else {
            best=candidate;
            selected=attempts.length;
          }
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
  const stop=complete(initial)?"initial":complete(current)?"met":used+cost>limit?"budget":radius<1/4096?"radius":"rounds";
  return {initial,current,attempts,history,stop,used,unstable};
}

/** Only an installed candidate goes to the independent screen. The
 * previous candidate never becomes the new source. Restart from the
 * referenced book with every earlier counterexample still in force. */
async function refine(a:Assembly,original:Result,axes:Axis[],checks:Requirement[],hold:Cases,points:Trial[],
  s:Spec,limit:number,guard?:Guard){
  const exchange:Exchange|undefined=s.challenge?{points,passes:[],added:[],screened:0,searched:0}:undefined;
  const design=hold.design.slice(),lookup=originals(a);
  let used=0;
  for(;;){
    const result=search(a,original,axes,checks,design,s.rounds,limit-used,guard);
    used+=result.used;
    if(!exchange||!s.challenge)return {...result,used,exchange,hold,lookup:undefined};
    const remaining=points.filter(p=>!exchange.added.includes(p.slot));
    const charge=remaining.length;
    const decision=result.stop!=="initial"&&result.stop!=="met"?"stalled":
      design.length>=4||exchange.added.length>=s.challenge.refinements?"limit":
      used+charge+2*(2+design.length)>limit?"budget":"ready";
    const candidate=result.current.systems[0];
    const response=challenge(lookup,candidate,remaining,checks,decision);
    exchange.searched+=result.used;
    exchange.screened+=response.cost;
    used+=response.cost;
    const deltas=settingsAt(axes,result.current.position).deltas;
    const conditions=[-1,...exchange.added].map((slot,i)=>{
      const condition=i===0?0:hold.design.length+i;
      const observed=result.current.observations.filter(x=>x.condition===condition);
      const high=worst(observed);
      return {slot,goal:high.goal,value:high.value,score:high.score,at:high.at,misses:observed.filter(x=>!x.pass).length};
    });
    exchange.passes.push({
      ordinal:exchange.passes.length+1,training:exchange.added.slice(),conditions,deltas,
      rounds:result.history.length,proposals:result.attempts.length,
      start:score(result.initial),finish:score(result.current),used:result.used,
      slopes:result.history.reduce((n,h)=>n+h.slopes,0),stop:result.stop,
      candidate:await releaseId(candidate.book),response
    });
    if(response.promote===undefined)
      return {...result,used,exchange,lookup,hold:{...hold,design,grid:remaining}};
    const promoted=points[response.promote];
    exchange.added.push(promoted.slot);
    design.push(promoted);
  }
}

export function designNames(r:Tuning){
  return ["Base",...r.request.design.map(c=>c.name),
    ...(r.exchange?.added.map(i=>r.exchange!.points[i].name)??[])];
}

export type Tuning=Awaited<ReturnType<typeof tune>>["report"];

// Same finite problem in the planner and the worker. No simulation or
// sampling of reserved inputs is needed to compute the replay budget.
export function planStudy(a:Assembly,input:unknown){
  const parsed=schema.safeParse(input);
  if(!parsed.success){
    const field=parsed.error.issues[0]?.path[0];
    if(field==="challenge")fail("Complete each grid value and set zero to four revisions.");
    if(field==="design"||field==="reserved")fail("Give each case a name and complete every input value.");
    if(field==="targets")fail("Set a finite upper or lower limit for every target.");
    fail("Select up to 12 settings and give each a nonnegative range with room to move.");
  }
  const s=parsed.data;
  const axes=dimensions(a,s),fixed=challenges(a,s,axes);
  const points=product(a,s,axes,fixed);
  const budget=Math.min(BOUNDS.cases,Math.floor(BOUNDS.studyWork/a.work));
  const reserved=reserve(a,{...fixed,grid:points});
  const limit=budget-reserved;
  if(2*a.work>BOUNDS.samples||limit<2*(1+fixed.design.length))
    fail("The current system cannot fit a proposal and all verification cases. Reduce the size of the study.");
  const planned=limits(a,s);
  const design=1+fixed.design.length,scenarios=a.book.scenarios?.length??0;
  const total=design+points.length+fixed.reserved.length+scenarios;
  if(planned.length*2*total>8192)
    fail("Reduce the number of checks or cases for a complete paired replay.");
  const revisions=Math.min(points.length,5-design,s.challenge?.refinements??0);
  const room=2*design+points.length+2*(design+1)<=limit;
  const overview={budget,reserved,search:limit,design,grid:points.length,heldOut:fixed.reserved.length,
    scenarios,replays:2*total,checks:planned.length,revisions,canRevise:revisions>0&&room};
  return {s,axes,fixed,points,budget,reserved,limit,planned,overview};
}

export async function tune(a:Assembly,input:unknown){
  const {s,axes,fixed,points,budget,reserved,limit,planned}=planStudy(a,input);
  const original=evaluate(a),checks=requirements(original,planned);
  const guard=s.stability?feedback(a,s.stability):undefined;
  const {initial,current,attempts,history,stop,used,exchange,hold,lookup,unstable}=await refine(a,original,axes,checks,fixed,points,s,limit,guard);
  const source=await releaseId(a.book);
  const frozen=current!==initial?await releaseId(current.systems[0].book):undefined;
  const validation=verify(a,current.systems[0],initial.runs,current.runs,checks,hold,lookup);
  const stability=guard?.finish(current.systems[0],hold);
  const blocked=validation.blocked??stability?.blocked??(stop==="initial"?"The original readings already meet all requested bounds.":
    !frozen?"No tested move reduced the worst miss while preserving the protected behavior.":undefined);
  const book=frozen&&!blocked&&stop==="met"?current.systems[0].book:undefined;
  const deltas=settingsAt(axes,current.position).deltas;
  const record={edition:exchange||stability?"fabric1.tuning.v2":"fabric1.tuning.v1",source,request:s,budget,used,reserved,work:a.work,exchange,stability,unstable,
    axes,checks,initial:initial.observations,final:current.observations,deltas,attempts,history,
    frozen,validation,stop,status:book?"eligible":!validation.blocked&&!stability?.blocked&&stop==="initial"?"unchanged":"held",blocked,draft:book?frozen:undefined};
  return {book,report:{...record,expected:"ftn_"+await sha256Hex(canonicalJson(record))}};
}
