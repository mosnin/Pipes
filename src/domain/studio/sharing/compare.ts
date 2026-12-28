import { z } from "zod";
import { parseUnit } from "@/domain/dynamics/units";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { type Assembly } from "../assemble";
import { preview } from "./curve";
import { evaluate } from "../evaluate";
import { audit } from "../boundary/audit";
import { choose } from "../boundary/catalog";
import { BOUNDS, address, fail } from "../format";
import { releaseId } from "../release";
import { arrangement, ordinal, splitBook, storageTree, type Arrangement } from "./partition";

export const indexSchema=z.union([z.number().int().nonnegative().safe(),z.string().regex(/^(0|[1-9][0-9]{0,510})$/)]);
export const requestSchema=z.strictObject({
  stock:address,reading:z.number().int().min(0).max(BOUNDS.measures-1).optional(),
  from:indexSchema.default(0),limit:z.number().int().min(1).max(16).default(8),
  locations:z.boolean().optional(),finer:z.boolean().optional(),expected:z.string().regex(/^fj_[0-9a-f]{64}$/).optional()
});
export type StorageRequest=z.input<typeof requestSchema>;
export type Result={
  locations?:[string,number,number][];detail?:ReturnType<typeof preview>;
  opening:number;closing:number;systemOpening:number;systemClosing:number;value?:number;measureUnit?:string;consistent:boolean;
  passed:number;tested:number;negative:number;warnings:number;shortages:number;eventsOk?:boolean;
};
export type Entry={
  index:string;banks:number;parked:number;
  id?:string;result?:Result;delta?:number;
  status:"measured"|"different opening"|"check signs"|"unreconciled"|"refused";
  reason?:string;
};
function close(x:number,y:number){return Math.abs(x-y)<=1e-9*Math.max(Math.abs(x),Math.abs(y),1e-24);}
export function defaultReading(a:Assembly){
  const root=a.goals.findIndex(g=>!g.scope);
  return root>=0?root:a.goals.length?0:undefined;
}

export function observeStorage(a:Assembly,stock:string,plan:Arrangement,reading?:number,exercise?:string,finer=false,locations=false,charts=false){
  const q=choose(a,"",stock);
  if(!q.typed||!parseUnit(q.unit)?.size)fail("Use declared compatible units for storage comparisons.");
  const test=evaluate(a,{},finer,"trace",exercise);
  const {run}=test;
  const totals=audit(run,q,"").totals;
  const stores:[string,number,number][]=[];
  let opening=0,closing=0;
  for(const key of plan.active){
    if(a.variables.get(key)?.part.kind!=="stock")fail("The owner of "+key+" changed.");
    if(locations&&stores.length<32)stores.push([key,run.series[key][0],run.series[key].at(-1)!]);
    opening+=run.series[key][0];closing+=run.series[key].at(-1)!;
  }
  if(!Number.isFinite(opening)||!Number.isFinite(closing))fail("The storage totals exceed the numeric range.");
  return {opening,closing,detail:charts?preview(test,plan.active):undefined,locations:locations?stores:undefined,systemOpening:totals.opening,systemClosing:totals.closing,consistent:totals.consistent,
    value:reading===undefined?undefined:test.readings[reading]?.value,
    measureUnit:reading===undefined?undefined:test.readings[reading]?.unit,negative:test.negatives.length,
    passed:test.passed,tested:test.tested,warnings:run.problems.length,
    shortages:test.demands.filter(d=>!d.fits||d.declared!==d.shares.length).length,eventsOk:test.events?.ok} satisfies Result;
}

/** Enumerate directly from a mixed-radix rank. A page is a bounded
 * experiment, with an explicit baseline even on later pages. */
export async function compareStorage(a:Assembly,input:unknown,exercise?:string,charts=false) {
  const parsed=requestSchema.safeParse(input);
  if(!parsed.success)fail(parsed.error.issues[0]?.message??"Check the shared stock request.");
  const {stock,from,limit,finer=false,locations=false,expected}=parsed.data;
  const reading=parsed.data.reading??defaultReading(a);
  const selected=reading===undefined?undefined:a.goals[reading]??fail("Choose a measurement from this model.");
  const tree=storageTree(a,stock),start=ordinal(from);
  if(start>=tree.count)fail("Choose a starting index below the arrangement count.");
  const source=await releaseId(a.book);
  const id="fj_"+await sha256Hex(canonicalJson(["fabric1.storage.v1",source,stock,reading,exercise,finer]));
  if(expected&&id!==expected)fail("The model or comparison changed. Restart at the original arrangement.");
  const base=arrangement(tree,BigInt(0));
  const factor=finer?2:1;
  const charge=a.work*factor;
  if(charge>BOUNDS.samples)fail("Reduce the horizon or choose the original time step.");
  const original=observeStorage(a,stock,base,reading,exercise,finer,locations,charts);
  const unit=choose(a,"",stock).unit;
  const entries:Entry[]=[];
  let next=start,budget=BOUNDS.studyWork-charge,simulations=1;
  while(next<tree.count&&entries.length<limit){
    const plan=arrangement(tree,next);
    const row={index:String(next),banks:plan.active.length,parked:plan.idle.length};
    try{
      const trial=splitBook(a,plan);
      const cost=trial===a?0:trial.work*factor;
      if(cost>budget)break;
      budget-=cost;
      if(trial!==a)simulations++;
      const result=trial===a?original:observeStorage(trial,stock,plan,reading,exercise,finer,locations,charts);
      const equal=close(original.opening,result.opening)&&close(original.systemOpening,result.systemOpening);
      const delta=original.value!==undefined&&result.value!==undefined?result.value-original.value:undefined;
      if(delta!==undefined&&!Number.isFinite(delta))fail("Measurement difference is outside the numeric range.");
      entries.push({...row,id:trial===a?source:await releaseId(trial.book),result,
        status:!equal?"different opening":!original.consistent||!result.consistent?"unreconciled":
          original.negative||result.negative?"check signs":"measured",
        delta:equal&&original.consistent&&result.consistent&&!original.negative&&!result.negative?delta:undefined});
    }catch(error){
      entries.push({...row,status:"refused",reason:error instanceof Error?error.message.slice(0,240):"Cannot simulate this arrangement."});
    }
    next++;
  }
  if(!entries.length)fail("Reduce the simulation horizon to compare this arrangement.");
  return {format:"fabric1.storage.v1" as const,id,source,stock,unit,exercise,dt:a.book.time.dt/factor,finer,
    metric:selected?{index:reading!,path:selected.variable,name:selected.name,reading:selected.reading,
      unit:original.measureUnit}:undefined,
    total:String(tree.count),from:String(start),next:next<tree.count?String(next):undefined,
    original,entries,simulations,work:BOUNDS.studyWork-budget};
}
export type Comparison=Awaited<ReturnType<typeof compareStorage>>;
