import type { Principal } from "../../cloud/transaction";
import type { Campaign, Lease } from "./types";

// Keep the wire read independent of the study, the model and the size of
// a screening receipt. Storage checks the current actor before projecting.
export type ScreenRead = {
  actor: Principal;
  id: string;
  key: string;
  part: number;
  readAt: number;
};
type Document = {workspaceId:string;refId?:string;data:unknown};
export type GroupHead = Omit<Lease,"receipt"> & {receipt?:{id:string}};
export type ScreenHead = Pick<Campaign,"state"|"rev"> & {
  engine:string;
  parts:number;
  lease?:GroupHead;
};

export function screenHead(
  {actor:{workspaceId},id,part}:ScreenRead,
  parent:Document|null|undefined,
  group:Document|null|undefined
): ScreenHead|null {
  if(!parent || parent.workspaceId!==workspaceId)return null;
  const {plan,rev,state}=parent.data as Campaign;
  if(plan.quote.id!==id)return null;
  const head={rev,state,engine:plan.quote.engine,parts:plan.quote.parts};
  if(!group)return head;
  if(group.workspaceId!==workspaceId || group.refId!==id)return null;
  const lease=group.data as Lease;
  if(lease.part!==part)return null;
  const {epoch,attempt,total,expires,receipt}=lease;
  return {...head,lease:{part,rev:lease.rev,epoch,attempt,total,expires,
    ...(receipt?{receipt:{id:receipt.id}}:{})}};
}
