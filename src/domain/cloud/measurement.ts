import {z} from "zod";
import {partition,bits, type Probe} from "@/domain/studio/decision/policy";
import {RunError} from "@/domain/runs/engine";
import {checkedJson} from "./rule";

const unit=z.string().max(80);
const address=z.string().regex(/^[a-z][a-z\d_]{0,63}(?:\.[a-z][a-z\d_]{0,63}){0,32}$/);
const number=z.number().min(-1e15).max(1e15);
export const measurementSchema=z.strictObject({
  test:z.number().int().min(0).max(11),path:address,timeUnit:unit,unit,
  at:number,settings:z.record(address,number).refine(v=>Object.keys(v).length<=16),
  cost:z.number().int().min(1).max(1_000_000),tolerance:z.number().min(1e-12).max(1e15),
  bands:z.array(z.tuple([z.number().int().min(0).max(11),z.number(),z.number()])).min(2).max(12)
});
export type Measurement=z.infer<typeof measurementSchema>;
const ref=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/);
export const requestSchema=measurementSchema.omit({bands:true}).extend({
  ticket:z.string().regex(/^prj_[0-9a-f]{32}\.[a-zA-Z][a-zA-Z0-9_-]{0,47}\.[1-4]$/)
});
export type ObservationRequest=z.infer<typeof requestSchema>;
export const receipt=z.strictObject({
  ticket:z.string().min(1).max(250),trial:ref,evidence:ref,at:number,unit,timeUnit:unit,value:z.number().min(-3e15).max(3e15)
});
export type Observation=z.infer<typeof receipt>;
export function routeName(mask:number){
  return "M"+bits(mask).map(k=>k+1).join("_");
}

// The same endpoint sweep is used when validating an imported task. Never let
// a manually renamed label change the meaning of an observed interval.
export function measurementRoutes(t:Measurement) {
  let full=0;
  const table:Probe={bands:Array(12).fill(null),cost:t.cost};
  for(const [model,low,high] of t.bands) {
    if(low>high || Math.abs(low)>3e15 || Math.abs(high)>3e15 || table.bands[model])
      throw new RunError("bad_request","Use distinct model indices and bounded closed intervals.");
    table.bands[model]={low,high};
    full|=1<<model;
  }
  const states=[...new Set(partition(table).map(cell=>cell.remaining))];
  if(states.includes(full) || states.length>8)
    throw new RunError("bad_request","Test "+(t.test+1)+" needs two to eight strictly smaller outcomes. Refine the measurement plan before dispatch.");
  return states.map(routeName);
}

export const ticketFor=(project:string,task:string,attempt:number)=>[project,task,attempt].join(".");
export function observationRequest(measurement:Measurement,ticket:string) {
  const {test,path,at,unit,timeUnit,settings,cost,tolerance}=measurement;
  return {test,path,at,unit,timeUnit,settings,cost,tolerance,ticket};
}

const reject=(issue:string):never=>{throw new RunError("conflict",issue);};
export function verifyObservation(measurement:Pick<Measurement,"unit"|"timeUnit"|"at">,ticket:string,raw:string) {
  const parsed=receipt.safeParse(checkedJson(raw));
  if(!parsed.success)return reject("Report one JSON reading with ticket, trial, evidence, at, timeUnit, unit and a finite numeric value. Use short reference IDs.");
  const record=parsed.data;
  if(record.ticket!==ticket)return reject("The reading belongs to another claim. Check the current ticket.");
  if(record.at!==measurement.at || record.unit!==measurement.unit || record.timeUnit!==measurement.timeUnit)
    return reject("Check the measurement time, time unit and signal unit against the request.");
  return record;
}
export function classifyMeasurement(measurement:Measurement,ticket:string,raw:string,prior:{trial?:string;evidence?:string}[]) {
  const record=verifyObservation(measurement,ticket,raw);
  if(prior.some(item=>item.trial===record.trial || item.evidence===record.evidence))
    return reject("Use a separate trial and evidence reference for each measurement in this project.");
  let mask=0;
  for(const [i,low,high] of measurement.bands)if(low<=record.value && record.value<=high)mask|=1<<i;
  return {record,route:mask?routeName(mask):undefined};
}
