import { z } from "zod";
import { RunError } from "@/domain/runs/engine";
import { decide, type Game } from "@/domain/studio/schedules/authority";
import { poolSchema } from "./reservations/schema";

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
export const agreementSchema=z.strictObject({timing:z.enum(["prior","current"]),input:poolSchema});
export type Agreement=z.infer<typeof agreementSchema>;
export const turnSchema=z.strictObject({step,table:turnTable.optional(),agreement:agreementSchema.optional()});
const evidence=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/);
export const turnReceipt=z.strictObject({ticket:z.string().min(1).max(250),lane:index,evidence});
export type TurnChoice={lane:number;evidence:string};
const invalid=(s:string):never=>{throw new RunError("bad_request",s);};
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

export function solve(t:TurnTable) {
  const game=gameOf(t);
  try {return decide(game,t.control);}
  catch {return invalid("Use one outcome per order and assign only free turns.");}
}
