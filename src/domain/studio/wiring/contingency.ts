import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {checkTransfer} from "@/domain/cloud/shared-text";
import type {Assembly} from "../assemble";
import {sameContent} from "../composition";
import {address,fail} from "../format";
import type {Request} from "./compile";
import {includes,solve,type Option} from "./fallback";
import {maxBytes,reopen,starting,type Proof} from "./record";

const format="fabric1.startup.v1";
export const policyId=z.string().regex(/^fk_[0-9a-f]{64}$/);
export const planSettings=z.strictObject({
  signals:z.array(z.strictObject({
    path:address,cost:z.number().int().min(0).max(1e9),
    tolerance:z.number().finite().nonnegative().default(0)
  })).max(12),
  budget:z.number().int().min(0).max(12e9),layouts:z.number().int().min(1).max(6),
  priority:z.enum(["fewest","performance"]).default("fewest")
});
export type Spec=z.output<typeof planSettings>;

export function rotating(a:Assembly):Request|undefined{
  if(a.book.root!=="yard")return;
  const q=starting(a);
  if(!q.loads.length)return;
  return {...q,loads:[{"east.load":24},{"west.load":24},{"north.load":14,"east.load":35},
    {"north.load":9,"west.load":35},{"north.load":19,"east.load":9,"west.load":35}]};
}

export function available(q:Request){
  return Array.from(new Set(q.loads.flatMap(v=>Object.keys(v)))).sort();
}

export function initial(q:Request):Spec{
  const signals=available(q).slice(0,12).map(path=>({path,cost:1,tolerance:0}));
  return {signals,layouts:q.loads.length+1,budget:signals.length,priority:"fewest"};
}

export function tested(proof:Proof):Option[]{
  const n=proof.request.loads.length+1;
  const {objective}=proof.request;
  const sign=objective?.direction==="max"?-1:1;
  return proof.candidates.filter(c=>c.runs.length===n&&c.status!=="invalid"&&c.status!=="unchecked").map(c=>({
    rank:c.rank,loss:c.runs.map(t=>{
      const tests=[t.normal,t.fine];
      if(tests.some(r=>!r.pass||!r.tests||objective&&r.value===undefined))return null;
      return objective?Math.max(...tests.map(r=>sign*r.value!)):0;
    })
  }));
}

/** Called only with the current system and a locally computed or fully
 * replayed study. No observation or assignment is trusted from a file. */
export function analyze(a:Assembly,p:Proof,raw:unknown){
  const parsed=planSettings.safeParse(raw);
  if(!parsed.success)fail("Set one to six layouts, up to twelve readings, integer costs and nonnegative error limits.");
  const paths=available(p.request);
  const settings={...parsed.data,signals:[...parsed.data.signals].sort((a,b)=>paths.indexOf(a.path)-paths.indexOf(b.path))};
  if(new Set(settings.signals.map(s=>s.path)).size!==settings.signals.length)fail("Use each reading once.");
  const signals=settings.signals.map(s=>{
    const base=a.controls.get(s.path);
    if(base===undefined||!paths.includes(s.path))fail("Choose readings from the declared load changes.");
    return {...s,values:[base,...p.request.loads.map(row=>Object.hasOwn(row,s.path)?row[s.path]:base)]};
  });
  const rows=tested(p),n=p.request.loads.length+1;
  const counts=Array.from({length:n},(_,i)=>rows.filter(r=>r.loss[i]!==null).length);
  const result=solve(n,rows,signals,settings);
  const {chosen}=result;
  const routes=chosen?.ranks.map((rank,i)=>({
    rank,case:i,values:chosen.inputs.map(j=>signals[j].values[i]),
    loss:rows.find(r=>r.rank===rank)!.loss[i]!
  }))??[];
  const required=chosen?.inputs.map(j=>signals[j].path)??[];
  return {settings,signals,counts,result,required,routes};
}
export type Plan=ReturnType<typeof analyze>;

export async function identify(p:Proof,plan:Plan){
  const value={format,expected:p.expected,plan,external_action_authorized:false};
  return {...value,policy:"fk_"+await sha256Hex(canonicalJson(value))};
}
export type Report=Awaited<ReturnType<typeof identify>>;

export function lookup(plan:Plan,observed:Record<string,number>){
  const {chosen}=plan.result;
  if(!chosen)fail("Resolve the blocked plan before matching a reading.");
  if(Object.keys(observed).length!==plan.required.length||
    plan.required.some(path=>!Object.hasOwn(observed,path)||!Number.isFinite(observed[path])))
    fail("Supply exactly the required readings as finite numbers.");
  const matched=plan.routes.filter(r=>chosen.inputs.every(j=>{
    const s=plan.signals[j];
    return includes(s,r.case,observed[s.path]);
  }));
  if(!matched.length)return {status:"outside" as const,rank:null,cases:[]};
  const rank=matched[0].rank;
  if(matched.some(r=>r.rank!==rank))fail("Conflicting routes. Recheck the plan.");
  return {status:"matched" as const,rank,cases:matched.map(r=>r.case),loss:Math.max(...matched.map(r=>r.loss))};
}

export async function exportPlan(a:Assembly,p:Proof,plan:Plan){
  checkTransfer(a.book);
  const report=await identify(p,plan);
  const text=JSON.stringify({format,study:{format:p.format,book:a.book,proof:p},report});
  if(new TextEncoder().encode(text).length>maxBytes)fail("Choose fewer tests to keep the file under 3 MiB.");
  return {text,policy:report.policy};
}

export async function openFile(text:string,progress?:(done:number,total:number)=>void){
  if(new TextEncoder().encode(text).length>maxBytes)fail("Choose a study up to 3 MiB.");
  const raw:unknown=JSON.parse(text);
  if(!raw||typeof raw!=="object"||!("format" in raw)||raw.format!==format)
    return {...await reopen(text,progress),report:undefined};
  const parsed=z.strictObject({format:z.literal(format),study:z.unknown(),report:z.record(z.string(),z.unknown())}).safeParse(raw);
  if(!parsed.success)fail("Open an exported startup plan.");
  const {study,report}=parsed.data;
  const {model,proof}=await reopen(JSON.stringify(study),progress);
  const spec=z.object({plan:z.object({settings:planSettings})}).safeParse(report);
  if(!spec.success)fail("Check the settings in the startup plan.");
  const checked=await identify(proof,analyze(model,proof,spec.data.plan.settings));
  if(!sameContent(report,checked))fail("The startup plan does not match the replay.");
  return {model,proof,report:checked};
}
