import { z } from "zod";
import type { SimulationResult } from "@/domain/dynamics/simulate";
import type { Audit } from "../boundary/audit";
import type { Account } from "../boundary/catalog";
import { fail } from "../format";
import { expand } from "./ledger";
import { gate, selection, solve } from "./solve";
import { ledgerId, originFormat, originId } from "./evidence";

const query=z.strictObject({
  view:z.enum(["summary","inputs","outputs","minimum","maximum","distribution","history"]).default("summary"),
  from:selection.optional(),to:selection.optional(),expected:z.string().regex(/^f[ol]_[a-f0-9]{64}$/).optional()
});

export async function inspectOrigin(input:unknown,run:SimulationResult,account:Account,b:Audit,source:string,balance:string,
  page:<T>(rows:T[])=>{items:T[];next?:number;total:number}){
  const parsed=query.safeParse(input);
  if(!parsed.success)fail(parsed.error.issues[0]?.message??"Choose origin inputs, outputs and a view.");
  const {view,from,to,expected}=parsed.data;
  if((view==="inputs"||view==="outputs")&&(expected?.startsWith("fo_")||from||to))fail("Discover ports before selecting them. Pin this page with the fl_ ledger ID.");
  const g=expand(run,account,b);
  const ledger=await ledgerId(g);
  if(expected?.startsWith("fl_")&&ledger!==expected)fail("Recorded capacities changed. Inspect a new ledger before paging.");
  const context={source,balance,ledger,unit:b.unit,interval:[b.first,b.last]};
  if(view==="inputs"||view==="outputs")return {...context,...page(g[view].map(({key,first,last,total})=>({key,first,last,total})))};
  const left=gate(g,g.inputs,from),right=gate(g,g.outputs,to);
  const solution=solve(g,left,right);
  const id=await originId(balance,ledger,left,right,solution);
  if(expected?.startsWith("fo_")&&id!==expected)fail("The model, time window or origin selection changed. Request a fresh summary.");
  const r=solution.result;
  const base={id,balance,ledger,unit:b.unit};
  if(view==="minimum"||view==="maximum"){
    const cut=r.cuts[view];
    return {...base,objective:view==="minimum"?"other exits":"selected exits",capacity:cut.total,
      ...page(cut.lines.map(({id,first,last,count,volume})=>({id,first,last,count,volume})))};
  }
  if(view==="distribution")return {...base,meaning:"Complete outlet totals in two feasible assignments. No independent row bounds.",
    ...page(r.destinations.map(({key,total,atMinimum,atMaximum})=>({key,total,atMinimum,atMaximum})))};
  if(view==="history")return {...base,meaning:"Cumulative witnesses for the endpoint. Curves can cross.",
    columns:["sample","time","markedInput","selectedOutput","atMinimum","atMaximum"],
    ...page(b.history.times.map((t,i)=>[b.first+i,t,r.history.supply[i],r.history.demand[i],r.history.minimum[i],r.history.maximum[i]]))};
  if(new TextEncoder().encode(JSON.stringify([left,right])).length>14_000)
    fail("Select fewer addresses for a compact origin summary.");
  return {...context,format:originFormat,id,from:left,to:right,supply:r.supply,demand:r.demand,minimum:r.minimum,maximum:r.maximum,
    aggregate:r.aggregate,width:r.spread,roundoff:[r.residualIn,r.residualOut],
    verified:true,storeIntervals:r.nodes,arcs:r.arcs,
    interpretation:"Divisible recorded volumes. Free routing inside a step, delay inventory pooled. No identity, FIFO or provenance assertion."};
}
