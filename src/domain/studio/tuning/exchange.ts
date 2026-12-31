import {canonicalJson} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {evaluate,type Settings} from "../evaluate";
import {fail,ModelError} from "../format";
import {protectionIssue} from "../adjoint/trial";
import {values,worst,type Axis,type Requirement,type Spec} from "./bounds";
import type {Cases,Reserved,Lookup} from "./validation";

export type Trial=Reserved&{slot:number};
export type Pressure={slot:number;score?:number;goal?:number;issue?:string;misses?:number;at?:number;value?:number};
export type Decision="promote"|"clear"|"limit"|"budget"|"stalled"|"invalid"|"protected"|"complete";
export type Response={rows:Pressure[];decision:Decision;cost:number;promote?:number};
export type Pass={
  // This is a diagnostic, never a way to apply an intermediate candidate.
  ordinal:number;training:number[];conditions:Pressure[];deltas:number[];rounds:number;proposals:number;
  start:number;finish:number;used:number;slopes:number;stop:string;candidate:string;
  response:Response;
};
export type Exchange={points:Trial[];passes:Pass[];added:number[];screened:number;searched:number};

const fingerprint=(inputs:Settings)=>canonicalJson(inputs);

/** Factors describe a finite product. Ignore only the unperturbed
 * combination because it is already a mandatory design case. Cases
 * describe simultaneous assignments. A design or withheld assignment
 * inside the product would count an input twice. */
export function product(a:Assembly,s:Spec,axes:Axis[],basics:Cases):Trial[]{
  const grid=s.challenge;
  if(!grid)return [];
  if(!basics.reserved.length)fail("Keep at least one separate reserved test outside the challenge grid.");
  const paths=new Set(axes.flatMap(x=>x.members.map(d=>d.path)));
  let points:Settings[]=[{}];
  for(const {path,values} of grid.factors){
    if(!a.controls.has(path)||paths.has(path))
      fail("Use each installed input once and keep it separate from every tuned copy. Check "+path+".");
    paths.add(path);
    const nominal=a.controls.get(path);
    if(new Set(values).size!==values.length||values.every(v=>v===nominal))
      fail("Use distinct values with at least one change on "+path+".");
    if(points.length*values.length>17)fail("Reduce the grid to at most 16 conditions beyond the base.");
    points=points.flatMap(row=>values.map(x=>x===nominal?row:{...row,[path]:x}));
  }
  const unique=points.filter(p=>Object.keys(p).length);
  if(!unique.length||unique.length>16)fail("Use one to sixteen conditions beyond the base.");
  const cases=[...basics.design,...basics.reserved];
  const planned=new Set(cases.map(c=>fingerprint(c.changes)));
  const names=new Set([...cases.map(c=>c.name.toLowerCase()),...(a.book.scenarios??[]).map(x=>x.id.toLowerCase())]);
  return unique.map((changes,slot)=>{
    const name="Grid "+(slot+1);
    if(planned.has(fingerprint(changes)))
      fail(name+" duplicates an existing case. Keep the grid separate from design inputs and reserved tests.");
    if(names.has(name.toLowerCase()))fail("Rename the existing case called "+name+".");
    return {slot,changes,name};
  });
}

/** A screening pass sees the remaining grid at the original resolution.
 * Withheld inputs and fine replays are unavailable here. Both designs
 * must be evaluated to check for changes to protected behavior. The
 * replay reserve covers each original once. Only a fresh candidate
 * reading adds work to the current screen. */
export function challenge(original:Lookup,candidate:Assembly,remaining:Trial[],requirements:Requirement[],
  decision:"ready"|"limit"|"budget"|"stalled"):Response{
  if(!remaining.length)return {rows:[],cost:0,decision:"complete"};
  if(decision!=="ready")return {rows:[],cost:0,decision};
  const rows:Pressure[]=[];
  let active:Pressure|undefined;
  for(const {slot,name,changes} of remaining){
    try{
      const before=original(name,changes),after=evaluate(candidate,changes);
      const tests=values(requirements,after),high=worst(tests);
      const row={slot,score:high.score,goal:high.goal,issue:protectionIssue(before,after),
        misses:tests.filter(x=>!x.pass).length,at:high.at,value:high.value};
      rows.push(row);
      // In declaration order on an exact tie. A protected event alone
      // has no meaningful derivative. Keep it for the full paired review.
      if(row.misses&&(!active||high.score>active.score!))active=row;
    }catch(e){
      if(!(e instanceof ModelError))throw e;
      rows.push({slot,issue:e.message});
    }
  }
  const result={rows,cost:remaining.length};
  if(rows.some(p=>p.score===undefined))return {...result,decision:"invalid"};
  if(active)return {...result,decision:"promote",promote:active.slot};
  return {...result,decision:rows.some(p=>p.issue)?"protected":"clear"};
}
