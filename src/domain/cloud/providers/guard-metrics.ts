import type {Change} from "../runtime";
import type {Stage} from "./check";

export const stages=["claim","begin","renew"] as const;
export const labels={claim:"Claim",begin:"Begin",renew:"Renew"};
export type Decision={
  stage:Stage;
  granted:number; missing:number; unverified:number;
  stopped:boolean;
};
export type Totals={
  commands:number; stopped:number; diverted:number;
  granted:number; missing:number; unverified:number;
};
export type Guards=Partial<Record<Stage,Totals>>;

// One command can pass several held candidates to find independent work.
// Record every task check, but charge a stop only when no work advanced.
export function decision(changes:readonly Change[]):Decision|undefined{
  let stage:Stage|undefined,granted=0,missing=0,unverified=0;
  let progressed=false;
  for(const {type,connection} of changes){
    if(type==="claimed"||type==="begun"||type==="renewed")progressed=true;
    if(!connection)continue;
    if(stage&&stage!==connection.stage)return;
    stage=connection.stage;
    if(connection.status==="available")granted++;
    else if(connection.status==="unavailable")missing++;
    else unverified++;
  }
  if(stage)return {stage,granted,missing,unverified,stopped:!progressed};
}

// This private association survives the request in memory. No serialized field,
// extra MCP output tokens, actor, task or toolkit can identify the command.
const byResponse=new WeakMap<object,Decision>();
export function measured<T extends object>(value:T,d:Decision|undefined){
  if(d)byResponse.set(value,d);
  return value;
}
export function decisionOf(value:unknown){
  return value&&typeof value==="object"?byResponse.get(value):undefined;
}

function valid(n:number){return Number.isSafeInteger(n)&&n>=0;}
export function addDecision(guards:Guards,d:Decision){
  const {stage,granted,missing,unverified,stopped}=d;
  const checks=granted+missing+unverified;
  if(!stages.includes(stage)||typeof stopped!=="boolean"||![granted,missing,unverified].every(valid)
    ||granted>1||checks<1||checks>128||(stopped&&granted!==0)
    ||(stage!=="claim"&&(checks!==1||stopped!==(granted===0))))return;
  const t=guards[stage]??={commands:0,stopped:0,diverted:0,granted:0,missing:0,unverified:0};
  t.commands++;
  t.granted+=granted;
  t.missing+=missing;
  t.unverified+=unverified;
  if(stopped)t.stopped++;
  else if(missing+unverified)t.diverted++;
}
export function exceeded(t:Totals,percent:number){
  return t.commands>0&&100*t.stopped>=percent*t.commands;
}

// Export each stage independently. A surge of unrelated calls cannot make
// a rare stage eligible. Allowlist every aggregate, including nested fields.
export function eligible(guards:Guards|undefined,minimum:number){
  const result:Guards={};
  for(const stage of stages){
    const t=guards?.[stage];
    if(!t||t.commands<minimum)continue;
    const {commands,stopped,diverted,granted,missing,unverified}=t;
    if(![commands,stopped,diverted,granted,missing,unverified].every(valid)
      ||stopped+diverted>commands||granted>commands-stopped
      ||granted+missing+unverified<commands||granted+missing+unverified>128*commands)continue;
    result[stage]={commands,stopped,diverted,granted,missing,unverified};
  }
  return Object.keys(result).length?result:undefined;
}
