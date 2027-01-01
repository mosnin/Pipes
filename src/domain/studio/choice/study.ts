import type { Assembly } from "../assemble";
import { fail } from "../format";
import { releaseId } from "../release";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { project } from "../continuous/model";
import { solve } from "../continuous/solver";
import { analyze } from "./policy";
import { bytes, coords, count, limits, read, type Cell, type Model, type Problem } from "./grid";

export type CaseResult={status:"safe"|"violation"|"inconclusive";path:string;from:string|null;by:string|null};
export type Progress={done:number;total:number};

export function trial(plan:Model,at:number[],choice:number){
  const overrides=Object.fromEntries(plan.axes.map((q,i)=>[q.path,q.settings[at[i]]]));
  return {...plan.trial,settings:{...plan.trial.settings,...overrides,...plan.alternatives[choice].settings}};
}

function build(a:Assembly,plan:Model,progress?:(p:Progress)=>void){
  const axes=plan.axes,worlds=count(axes),alternatives=plan.alternatives;
  const total=worlds*alternatives.length;
  const cases:CaseResult[][][]=[];
  let work=0,done=0;
  for(let world=0;world<worlds;world++){
    const at=coords(axes,world),tests:CaseResult[][]=[];
    for(let k=0;k<alternatives.length;k++){
      const m=project(a,trial(plan,at,k));
      work+=m.work.total;
      // All choices use the same grid and matrix dimensions.
      if((!done&&m.work.total*total>limits.solve)||work>limits.solve)
        fail("These continuous checks exceed the combined budget. Reduce intervals, options or conditions.");
      const result=solve(m);
      const detail=result.checks.map(c=>({
        status:plan.horizon==="forever"?c.allTime:c.status,path:c.target.path,
        from:c.earliest?.from??null,by:c.earliest?.by??null
      }));
      tests.push(detail);
      progress?.({done:++done,total});
    }
    cases.push(tests);
  }
  return {cases,work};
}

type Compiled=ReturnType<typeof build>;
function evaluate(plan:Model,compiled:Compiled){
  const {cases,work}=compiled;
  const axes=plan.axes.map(({name,levels,observable})=>({name,levels,observable}));
  const alternatives=plan.alternatives.map(x=>x.name);
  const rows:Cell[]=cases.map((tests,world)=>{
    const values=Object.fromEntries(tests.map((detail,k)=>{
      const option=plan.alternatives[k];
      // Eligibility is a separate criterion per target. A positive value
      // excludes the option. An open check remains unknown even on export.
      return [option.name,[option.cost,...detail.map(c=>c.status==="safe"?0:c.status==="violation"?1:null)]];
    }));
    return {at:coords(axes,world),values};
  });
  const problem:Problem={id:plan.id,unit:plan.unit,regret:plan.regret,axes,alternatives,
    limits:plan.trial.targets.map((_,i)=>"target"+(i+1)),rows};
  return {problem,cases,work};
}

function calculate(plan:ReturnType<typeof read>,run:(plan:Model)=>Compiled){
  const {problem,cases,work}=plan.kind==="grid"?{problem:plan.problem,cases:null,work:0}:evaluate(plan,run(plan));
  const decision=analyze(problem,plan);
  return {plan,problem,cases,work,decision};
}
export function study(a:Assembly,input:unknown,progress?:(p:Progress)=>void){
  return calculate(read(input),plan=>build(a,plan,progress));
}
export type Study=ReturnType<typeof study>;

export function transferable({problem}:Study){
  if(problem.rows.some(r=>Object.values(r.values).some(v=>v.includes(null))))return false;
  return problem.axes.reduce((n,a)=>n*(2*a.levels.length-1),1)*problem.alternatives.length*(1+problem.limits.length)<=2_500_000;
}

async function seal(source:string,result:Study){
  const {plan,problem,cases,decision:d,work}=result;
  const digest=await sha256Hex(canonicalJson({problem,cases,ledger:d.ledger}));
  const record={format:"fabric1.choice.v1",source,plan,checks:cases?count(problem.axes)*problem.alternatives.length:0,
    conditions:problem.rows.length,options:problem.alternatives.length,work,search:d.work,
    status:d.status,lower:d.floor,upper:d.worst,open:d.open,blocked:d.blocked,witness:d.witness,
    fixed:d.upper.fixed,points:d.upper.points,tree:d.upper.tree,minimumWait:d.upper.minimumWait,
    evidence:digest,external_action_authorized:false};
  const payload=canonicalJson(record);
  if(new TextEncoder().encode(payload).length>bytes*2-256)fail("Reduce the number of policy branches.");
  const expected="fpol_"+await sha256Hex(payload);
  return {...result,record:{...record,expected}};
}
export async function assess(a:Assembly,input:unknown,progress?:(p:Progress)=>void){
  return seal(await releaseId(a.book),study(a,input,progress));
}

// One worker or authorized request retains at most one solved grid. Only
// prices, labels and availability can change without a fresh simulation.
// Never trust calculations supplied in a file or from another request.
export function createDesk(){
  let previous:{key:string;compiled:Compiled}|undefined;
  return async(a:Assembly,input:unknown,progress?:(p:Progress)=>void)=>{
    const source=await releaseId(a.book);
    let reused=false;
    const result=calculate(read(input),plan=>{
      const key=canonicalJson({source,trial:plan.trial,horizon:plan.horizon,
        axes:plan.axes.map(q=>[q.path,q.settings]),options:plan.alternatives.map(q=>q.settings)});
      if(previous?.key===key){
        reused=true;
        return structuredClone(previous.compiled);
      }
      const compiled=build(a,plan,progress);
      previous={key,compiled:structuredClone(compiled)};
      return compiled;
    });
    return {result:await seal(source,result),reused};
  };
}
export type Assessment=Awaited<ReturnType<typeof assess>>;

export async function verify(a:Assembly,text:string,progress?:(p:Progress)=>void){
  if(text.length>bytes*2||new TextEncoder().encode(text).length>bytes*2)
    return fail("Use a policy review up to 2 MiB.");
  let file;
  try{file=JSON.parse(text);}catch{return fail("Choose a policy review JSON file.");}
  if(file?.format!=="fabric1.choice.v1"||typeof file.expected!=="string")
    return fail("Choose a Fabric1 policy review.");
  if(file.source!==await releaseId(a.book))return fail("Open the matching system revision before verifying the policy.");
  const current=await assess(a,file.plan,progress);
  if(file.expected!==current.record.expected||text.trim()!==JSON.stringify(current.record))
    return fail("Policy review differs from the current calculation. Use the original export.");
  return current;
}
