import {canonicalJson,sha256Hex} from "../../runs/version";
import type {Assembly} from "../assemble";
import {capacity} from "../capacity";
import {fail,join,parentOf,unprefix} from "../format";
import {releaseId} from "../release";
import {compareLanguage,languageEvidence,four,type Four} from "./language";
import {reconcile,type Picks} from "./reconcile";
import {compareSamples,relation} from "./samples";

export const MERGE="fabric1.review.v1";
type Triple=[Assembly,Assembly,Assembly];
const id=async(prefix:string,input:unknown)=>prefix+await sha256Hex(canonicalJson(input));

/** Record what a change to a definition actually installs. Start at
 * the outermost mount, whose explicit setting wins during expansion. */
function installed(model:Assembly,key:string){
  const part=model.variables.get(key)?.part;
  if(part?.kind!=="constant")return null;
  const owner=parentOf(key);
  const definition=model.scopes.get(owner)!.definition.id;
  const places=owner?owner.split("."):[];
  let path="";
  for(const name of places){
    path=join(path,name);
    const settings=model.scopes.get(path)?.instance?.settings;
    if(settings&&Object.hasOwn(settings,unprefix(key,path)))
      return {value:part.value,definition,override:path};
  }
  return {value:part.value,definition};
}

export function changesInUse(models:Four<Assembly>){
  const ids=new Set<string>();
  for(const a of models)for(const [k,v] of a.variables)if(v.part.kind==="constant")ids.add(k);
  const changedDefaults=new Set<string>();
  for(const a of models)for(const d of a.book.definitions)for(const p of d.parts){
    if(p.kind!=="constant")continue;
    const name=join(d.id,p.id);
    if(changedDefaults.has(name))continue;
    const same=models.every(x=>{
      const part=x.book.definitions.find(s=>s.id===d.id)?.parts.find(c=>c.id===p.id);
      return part?.kind==="constant"&&part.value===p.value;
    });
    if(!same)changedDefaults.add(name);
  }
  return Array.from(ids).sort().flatMap(key=>{
    const entries=four(models,a=>installed(a,key));
    const values=four(entries,v=>v?.value??null);
    const changed=entries.some(v=>v&&changedDefaults.has(join(v.definition,key.slice(key.lastIndexOf(".")+1))));
    if(!changed&&entries.every(e=>e?.value===entries[0]?.value&&e?.definition===entries[0]?.definition&&e?.override===entries[0]?.override))return [];
    return [{path:key,entries,changedDefault:changed,relation:relation(values)}];
  });
}

export function budgets(models:Four<Assembly>){
  const demands=four(models,a=>new Map(capacity(a).map(d=>[d.id,d])));
  const ids=new Set(demands.flatMap(data=>Array.from(data.keys())));
  return Array.from(ids).sort().map(key=>{
    const entries=four(demands,data=>{
      const d=data.get(key);
      return d?{limit:d.limit,peak:d.peak,margin:d.margin,unit:d.unit}:null;
    });
    const margin=four(entries,e=>e?.margin??null);
    const unit=entries.find(Boolean)!.unit;
    const comparable=entries.every(e=>!!e&&e.unit===unit);
    return {id:key,name:demands.find(d=>d.has(key))!.get(key)!.name,entries,unit,comparable,
      jointOverrun:comparable&&margin[1]!>=0&&margin[2]!>=0&&margin[3]!<0};
  });
}

export async function scan(inputs:Triple,picks:Picks={},scenario?:string){
  const [base,left,right]=await Promise.all(inputs.map(a=>releaseId(a.book)));
  const sources={base,left,right};
  const stamp=await id("fm_",[MERGE,sources]);
  const change=reconcile(...inputs,picks);
  const editCount=change.rows.length;
  const conflicts=change.rows.filter(row=>row.action==="conflict").length;
  const summary={engine:MERGE,sources,stamp,editCount,conflicts,pending:change.pending};
  const changes={...summary,...change};
  if(!change.candidate)return {...changes,outcome:undefined};
  const models:Four<Assembly>=[...inputs,change.candidate];
  const target=await releaseId(change.candidate.book);
  const language=compareLanguage(models);
  const replay=compareSamples(models,scenario);
  const pools=budgets(models);
  const controls=changesInUse(models);
  const flags:string[]=[];
  if(language?.witnesses.length)flags.push("Event behavior differs");
  if(language&&!language.closed)flags.push("Event check incomplete");
  if(replay.status==="different")flags.push("Sampled responses differ");
  if(replay.status==="unknown"||replay.reason||replay.grids.some(g=>g.incompatible))flags.push("Replay incomplete");
  if(replay.status==="none"&&!language)flags.push("No response check available");
  if(replay.grids.some(g=>g.checked[3].tested>g.checked[3].passed||g.checked[3].negative))
    flags.push("Candidate checks need attention");
  if(replay.grids.some(g=>g.measures.some(m=>m.passes[3]===false||(m.passes[0]!==null&&m.passes[3]===null))))
    flags.push("Original targets missed or unavailable");
  if(replay.grids.some(g=>g.measures.some(m=>!m.retained[3])))
    flags.push("Original measurement definitions changed");
  if(controls.some(c=>c.relation!=="same"&&c.relation!=="preserved"))
    flags.push("Installed settings differ");
  if(pools.some(p=>p.entries[3]&&p.entries[3].margin<0))flags.push("Resource limit exceeded");
  if(pools.some(p=>!p.comparable))flags.push("Pool scope or units changed");
  const proof={engine:MERGE,stamp,target,picks,...(scenario?{scenario}:{}),flags};
  // Bind both the decision and the evidence. Exact replay with a
  // different engine or different samples requires a fresh review.
  const expected=await id("fr_",{...proof,language:languageEvidence(language),replay,pools,controls});
  return {...changes,outcome:{...proof,expected,language,replay,pools,controls}};
}
export type Review=Awaited<ReturnType<typeof scan>>;
export type Outcome=NonNullable<Review["outcome"]>;
export type ReviewNote={
  engine:string;stamp:string;left:string;right:string;expected:string;
  picks:Picks;scenario?:string;flags:string[];
};

export function confirmReview(review:Review,expected:string,acknowledge=false){
  const {candidate,outcome}=review;
  if(!candidate||!outcome)return fail("Resolve all conflicts and validate the combined system.");
  if(outcome.expected!==expected)fail("The review changed. Compare the same three sources again.");
  if(outcome.flags.length&&!acknowledge)fail("Review the outstanding findings before accepting a draft.");
  const {left,right}=review.sources;
  const {engine,stamp,picks,flags,scenario}=outcome;
  const note:ReviewNote={engine,stamp,left,right,expected,picks,flags,...(scenario?{scenario}:{})};
  return {candidate,note};
}
