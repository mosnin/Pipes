import {z} from "zod";
import type {Study} from "../study";
import {sweepKey,MAX_PARTS,type Plan,type Quote} from "./plan";
import {byOrder,type Point,type Piece,type Result} from "./reduce";

export const partNumber=z.number().int().min(0).max(MAX_PARTS-1);
export const taskSchema=z.strictObject({id:sweepKey,part:partNumber});
const revision=z.number().int().nonnegative();
const request=z.record(z.string(),z.unknown());
const selection=z.string().regex(/^sd_[a-f0-9]{40}$/);
export const commandSchema=z.discriminatedUnion("op",[
  z.strictObject({op:z.literal("start"),request,expected:sweepKey}),
  z.strictObject({op:z.enum(["pause","resume","freeze"]),id:sweepKey,rev:revision}),
  z.strictObject({op:z.literal("confirm"),id:sweepKey,rev:revision,decision:selection})
]);

export type Command=z.infer<typeof commandSchema>;
export type Task=z.infer<typeof taskSchema>;
export type Decision={id:string;rank:string;passing:number;invalid:number;frontier:number;shortlist:string[]};
type Miss={condition:number;half:boolean;reason:"measurement"|"resources"|"stock"|"event"|"run"|"check";reading?:number};
export type Evidence={study:string;confirmed:boolean;safe:boolean;improved:boolean;reserved:number;miss?:Miss};

/** Report the first failed reserved case on the selected design. Never
 * attach conditions, measurements or raw trial errors to worker status. */
export function finalEvidence(id:string,s:Study):Evidence{
  const out:Evidence={study:id,confirmed:s.confirmed,safe:s.safe,improved:s.improved,reserved:s.spec.validation.length};
  if(!out.reserved||s.confirmed)return out;
  for(const row of s.trials){
    if(row.candidate!==s.selected||row.phase==="design"||row.complete)continue;
    const half=row.phase==="finer";
    const condition=row.scenario-(half?s.spec.design.length:0);
    if(condition<0||condition>=out.reserved)continue;
    const reason=row.error?"run":row.breaches.length?"measurement":row.budgets||row.missing?"resources":
      row.unsafe?"stock":row.events?.misses.length||row.events?.violations?"event":"check";
    out.miss={condition,half,reason,...(reason==="measurement"?{reading:row.breaches[0]}:{})};
    break;
  }
  return out;
}
export type Campaign={
  rev:number;plan:Plan;created:number;updated:number;
  state:"running"|"paused"|"frozen"|"checking"|"finished";
  decision?:Decision;final?:Evidence;checking?:{expires:number;attempt:number};
};
export type Lease={
  rev:number;part:number;epoch:number;attempt:number;total:number;expires:number;receipt?:Piece;
};
export const LEASE_MS=90_000;
export const MAX_ATTEMPTS=3;
export type Header=Pick<Campaign,"rev"|"created"|"updated"|"state"|"decision"|"final"|"checking">&{quote:Quote};
export type Progress={done:number[];ready:number[];busy:number[];held:number[];attempts:number;retryAt?:number};
export type Status=Header&Progress&{observed:number};
export type Acceptance={id:string;part:number;state:"accepted"|"busy";receipt?:string;attempts:number;replayed?:boolean;retryAt?:number};

export function header({plan:{quote},rev,state,created,updated,decision,final,checking}:Campaign):Header{
  return {quote,rev,state,created,updated,...(decision?{decision}:{}),...(final?{final}:{}),...(checking?{checking}:{})};
}
export function decisionView(r:Result):Decision {
  return {id:r.id,rank:r.best.rank,passing:r.passing,invalid:r.invalid,frontier:r.frontier.length,shortlist:r.shortlist};
}
export function progress(c:Campaign,leases:Lease[],now:number):Progress{
  const stages=new Map(leases.map(l=>[l.part,l]));
  const p:Progress={done:[],ready:[],busy:[],held:[],attempts:0};
  for(let i=0;i<c.plan.quote.parts;i++){
    const item=stages.get(i);
    p.attempts+=item?.total??0;
    if(item?.receipt){ p.done.push(i);continue; }
    if(c.state!=="running"){ p.held.push(i);continue; }
    if(item?.epoch===c.rev){
      if(item.expires>now){
        p.busy.push(i);
        p.retryAt=Math.min(p.retryAt??Infinity,item.expires);
        continue;
      }
      if(item.attempt>=MAX_ATTEMPTS){p.held.push(i);continue;}
    }
    p.ready.push(i);
  }
  return p;
}

export function pageRows(result:Result,mode:"leaderboard"|"frontier"|"shortlist",offset=0,limit=8){
  const ids=new Set(mode==="frontier"?result.frontier:result.shortlist);
  const rows=result.rows.filter(row=>mode==="leaderboard"||ids.has(row.rank)).sort(byOrder);
  const entries=rows.slice(offset,offset+limit).map(({rank,cost,value,failed,disagreements,passed,invalid,order,risk,changes}:Point)=>({
    rank,cost,changes,passed,invalid,failedConditions:failed,disagreements,breaches:order[4],
    ...(value===undefined?{}:{value}),...(risk===undefined?{}:{risk})
  }));
  return {decision:result.id,entries,total:rows.length,...(offset+limit<rows.length?{next:offset+limit}:{})};
}
