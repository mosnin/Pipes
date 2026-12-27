import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {invalid,parse,planOf} from "../plan";
import {revisedHierarchy} from "../hierarchy";
import type {Version} from "../records";
import {atPoint,materialize,poolCells,poolSchema,score,solvePool,type Solution} from "./solve";

export const reservationSchema=z.strictObject({
  version:z.string().regex(/^bp_[a-f0-9]{20,32}$/),
  input:poolSchema,point:z.number().int().min(0).max(4095),expected:z.string().regex(/^[a-f0-9]{64}$/)
});
export type ReservationRequest=z.infer<typeof reservationSchema>;
const engine="fabric1.pool.v1";
export async function reservation(version:string,r:Solution,point:number) {
  const calendar=materialize(r,atPoint(r,point));
  if(!calendar.fits)invalid("Choose a calendar within the shared limit.");
  const before=score(r.original);
  const expected=await sha256Hex(canonicalJson([engine,version,r.input,point,before,calendar]));
  return {engine,version,input:r.input,point,expected,before,calendar};
}
export type Reservation=Awaited<ReturnType<typeof reservation>>;

export function requestFor({version,input,point,expected}:Reservation):ReservationRequest {
  return {version,input,point,expected};
}

/** Never import a caller's bounds as an approved policy. Re-solve
 * against the pinned parent and narrow only the local dispatch sets.
 * A revision carries no evaluation, release, lease or new permission. */
export async function reserveVersion(source:Version,request:ReservationRequest) {
  const req=parse(reservationSchema,request);
  if(source.id!==req.version||source.state==="retired")invalid("Choose the original active version.");
  const r=solvePool(poolCells(source.plan),req.input);
  const pool=await reservation(source.id,r,req.point);
  if(req.expected!==pool.expected)invalid("The selected reservation changed. Review the tradeoffs again.");
  const allocations=new Map(pool.calendar.rows.map(x=>[x.id,x]));
  const tasks=source.plan.tasks.map(t=>{
    const cap=allocations.get(t.id);
    if(!cap||cap.source===cap.orders.length)return t;
    const first=t.turn!;
    return {...t,turn:{...first,table:{...first.table!,allow:cap.orders}}};
  });
  const name=("Reserved · "+source.plan.name.replace(/^Reserved · /,"")).slice(0,100);
  const plan=planOf({...source.plan,name,tasks});
  return {plan,pool,pins:source.pins,sources:source.sources,hierarchy:revisedHierarchy(source,plan)};
}
