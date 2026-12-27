import { z } from "zod";
import { RunError } from "@/domain/runs/engine";
import { decide, follow, type Game } from "@/domain/studio/schedules/authority";
import { ticketFor } from "./measurement";
import { checkedJson } from "./rule";
import type { Plan, Task } from "./plan";
import type { Project } from "./runtime";

const index=z.number().int().min(0).max(3);
const step=z.number().int().min(1).max(12);
const lane=z.strictObject({
  source:z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),batch:z.number().int().min(1).max(64)
});

/** Only the first task holds a table. Subsequent tasks refer to their
 * unique predecessor by an ordinary dependency so existing hierarchy
 * rebasing and receipt binding apply to every level of the composition. */
export const turnTable=z.strictObject({
  lanes:z.array(lane).min(2).max(4),slots:step,fixed:z.array(index).max(12),
  allow:z.array(z.number().int().min(0).max(63)).min(1).max(64).optional(),
  control:z.array(step).max(6),outcomes:z.array(z.enum(["pass","unknown","fail"])).min(1).max(64),
  start:z.number(),cadence:z.number().positive(),unit:z.string().regex(/^[a-z][a-z_]{0,31}$/)
});
export type TurnTable=z.infer<typeof turnTable>;
export const turnSchema=z.strictObject({step,table:turnTable.optional()});
const evidence=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/);
export const turnReceipt=z.strictObject({ticket:z.string().min(1).max(250),lane:index,evidence});
export type TurnChoice={lane:number;evidence:string};
const invalid=(s:string):never=>{throw new RunError("bad_request",s);};
const conflict=(s:string):never=>{throw new RunError("conflict",s);};
export const turnOwner=(t:TurnTable,k:number)=>k<=t.fixed.length?"fixed":t.control.includes(k)?"dispatcher":"outside";

/** A parent may narrow a dispatch language. Original test outcomes
 * remain separate. Authority and prefix eligibility are still checked. */
export function gameOf(t:TurnTable):Game {
  const allowed=t.allow && new Set(t.allow);
  if(t.allow?.some((i,k)=>t.outcomes[i]!=="pass" || (k>0 && t.allow![k-1]>=i)))
    invalid("Allow distinct passing orders in ascending order.");
  return {width:t.lanes.length,slots:t.slots,fixed:t.fixed,
    outcomes:allowed?t.outcomes.map((s,i)=>allowed.has(i)?s:"fail"):t.outcomes};
}

function solve(t:TurnTable) {
  const game=gameOf(t);
  try {return decide(game,t.control);}
  catch {return invalid("Use one outcome per order and assign only free turns.");}
}

/** Check the whole component even on imports, edits, policy changes and
 * namespaced mounts. A partial prefix cannot escape through a side edge.
 * The only output is the final result after its human approval. */
export function validateTurns(plan:Plan) {
  const tasks=plan.tasks.filter(t=>t.turn);
  if(!tasks.length)return;
  const seen=new Set<string>();
  const successors=(id:string)=>plan.tasks.filter(t=>t.needs.includes(id));
  for(const start of tasks.filter(t=>t.turn!.step===1)) {
    const table=start.turn!.table??invalid("The first turn needs a decision table.");
    const viable=solve(table).kept;
    if(table.allow && viable!==table.allow.length)
      invalid("Keep every outside response at every admitted prefix.");
    if(new Set(table.lanes.map(l=>l.source)).size!==table.lanes.length ||
       !Number.isFinite(table.start+(table.slots-1)*table.cadence) || !viable)
      invalid("Use distinct streams, finite times and at least one viable response.");
    const chain:Task[]=[];
    let task=start;
    for(let k=1;k<=table.slots;k++) {
      if(seen.has(task.id)||task.turn?.step!==k||!!task.turn?.table!==(k===1)||
        task.kind!=="agent"||task.effect!=="read"||task.when||task.routes||task.measurement||task.merge||task.voteLimit)
        invalid("Each turn needs one read-only choice with its original position.");
      if(k>1&&(task.needs.length!==1 || task.waitOnly?.[0]!==chain[k-2].id))
        invalid("Use a scheduling barrier after the previous turn. Keep evidence private until review.");
      seen.add(task.id);chain.push(task);
      if(k<table.slots) {
        const children=successors(task.id);
        if(children.length!==1)invalid("Complete the whole turn sequence before sharing results.");
        task=children[0];
      }
    }
    const children=successors(task.id);
    const review=children.find(t=>t.kind==="approval"),output=children.find(t=>t.kind==="merge");
    if(children.length!==2||!review||!output || review.needs.length!==1||review.waitOnly?.length||review.when||review.merge||
       output.merge?.length!==1||output.merge[0]!==task.id||output.needs.length!==2||
       output.waitOnly?.[0]!==review.id||output.waitOnly.length!==1||output.guard||output.when||
       successors(review.id).length!==1)
      return invalid("Send the final turn to a human reviewer and release only its approved transcript.");
    for(const t of chain) {
      const side=turnOwner(table,t.turn!.step)==="dispatcher"?"build":"review";
      if(!t.duties?.some(d=>d.group===output.id && d.side===side))
        invalid("Keep the intake and dispatcher duties separate for this transcript.");
    }
  }
  if(seen.size!==tasks.length)invalid("Every turn needs its complete decision table and preceding choices.");
}

/** Resolve the occurrence that contains a selected task. Use dependency
 * IDs so a second copy of the same release has its own duties and record. */
export function turnSequence(plan:Plan,task:Task) {
  let first=task;
  if(task.kind==="merge" && task.merge?.length===1)
    first=plan.tasks.find(t=>t.id===task.merge![0])!;
  if(task.kind==="approval" && task.needs.length===1)
    first=plan.tasks.find(t=>t.id===task.needs[0])!;
  if(!first?.turn)return;
  while(first.turn!.step>1)first=plan.tasks.find(t=>t.id===first.needs[0])!;
  const table=first.turn!.table!;
  const tasks=[first];
  while(tasks.length<table.slots){
    const after=tasks.at(-1)!.id;
    tasks.push(plan.tasks.find(t=>t.needs.includes(after))!);
  }
  const last=tasks.at(-1)!.id;
  const review=plan.tasks.find(t=>t.kind==="approval"&&t.needs.includes(last))!;
  const output=plan.tasks.find(t=>t.kind==="merge"&&t.merge?.includes(last))!;
  return {table,tasks,review,output};
}

export function canReviewTurns(plan:Plan,p:Project,task:Task,actor:string) {
  return task.kind!=="approval"||!turnSequence(plan,task)?.tasks.some(t=>p.work[t.id].workers?.includes("user:"+actor));
}

const letters=(path:number[])=>path.map(i=>"ABCD"[i]).join("");
export function turnAt(table:TurnTable,path:number[]) {
  const k=path.length,offset=table.fixed.length;
  if(k>=table.slots || path.some((v,i)=>i<offset && v!==table.fixed[i]))
    return conflict("The turn history does not match this policy.");
  const node=follow(solve(table),path.slice(offset));
  if(!node.kept)return conflict("This prefix is outside the policy.");
  const owner=turnOwner(table,k+1);
  const choices=table.lanes.flatMap(({source,batch},lane)=>{
    const kept=owner==="fixed" ? table.fixed[k]===lane?node.kept:0 : node.children[lane].kept;
    if(!kept)return [];
    return [{lane,source,batch:path.filter(i=>i===lane).length+1,commands:batch,kept}];
  });
  return {turn:k+1,slots:table.slots,owner,at:table.start+k*table.cadence,unit:table.unit,
    prefix:letters(path),kept:node.kept,choices};
}

function history(plan:Plan,p:Project,task:Task) {
  const previous:TurnChoice[]=[];
  let cursor=task;
  for(let i=task.turn!.step-1;i>0;i--) {
    const id=cursor.needs[0],row=p.work[id];
    if(row.phase!=="done"||!row.turn)return conflict("Missing previous turn.");
    previous.unshift(row.turn);
    cursor=plan.tasks.find(t=>t.id===id)!;
  }
  const table=cursor.turn!.table!,path=previous.map(r=>r.lane);
  const request={ticket:ticketFor(p.id,task.id,p.work[task.id].attempt),...turnAt(table,path)};
  return {previous,table,path,request};
}
export const turnRequest=(plan:Plan,p:Project,task:Task)=>history(plan,p,task).request;
export type TurnRequest=ReturnType<typeof turnRequest>;

/** A claimant reports one observation. The server recomputes the current
 * options and only the server derives a complete schedule and ordinal.
 * Rejections occur before metering, lease mutation or release of a result. */
export function acceptTurn(plan:Plan,p:Project,task:Task,raw:string) {
  const parsed=turnReceipt.safeParse(checkedJson(raw,true));
  if(!parsed.success)return conflict("Supply one JSON turn with ticket, numeric lane and a short evidence reference.");
  const {ticket,lane,evidence}=parsed.data;
  const {previous,table,path,request}=history(plan,p,task);
  if(ticket!==request.ticket)return conflict("The turn belongs to another claim.");
  if(previous.some(t=>t.evidence===evidence))return conflict("This evidence already supported a turn in this sequence.");
  const choice=request.choices.find(c=>c.lane===lane)??conflict("Choose one of the streams available on this turn.");
  const sequence=[...path,lane],done=sequence.length===table.slots;
  const order=sequence.slice(table.fixed.length).reduceRight((ordinal,v)=>ordinal*table.lanes.length+v,0);
  if(done && table.outcomes[order]!=="pass")return conflict("This order is outside the verified set.");
  const record={turn:request.turn,lane,stream:choice.source,batch:choice.batch,sequence:letters(sequence),kept:choice.kept,
    ...(done?{order,evidence:[...previous.map(t=>t.evidence),evidence]}:{evidence})};
  return {choice:{lane,evidence},result:JSON.stringify(record)};
}
