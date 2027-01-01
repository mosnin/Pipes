import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {releaseId} from "../release";
import {unit} from "../switching/interval";
import {indices} from "./choose";
import {parameters,analyze,type Study} from "./model";
import {verifyOptimum} from "./verify";

export const reference=z.string().regex(/^fdg_[0-9a-f]{64}$/);
export const bytes=256*1024;
const format="fabric1.diagnosis.v1";
const schema=z.strictObject({
  format:z.literal(format),source:z.string().regex(/^fs_[0-9a-f]{64}$/),
  expected:reference,plan:parameters,external_action_authorized:z.literal(false),
  evidence:z.record(z.string(),z.unknown())
});

export function summary(r:Study){
  const {choice,lower,full,status,curve,need,rows,subsets,exact,tried}=r.study;
  const groups=new Set(r.plan.designs.map(d=>d.group)).size;
  return {status,groups,need,tests:indices(choice.set),cost:choice.cost,minimum:choice.minimum,
    covered:choice.pairs,pairs:rows.length,lower:lower?.cost??null,guaranteed:full?.cost??null,exact,
    gap:rows.findIndex(p=>indices(p.seen).length<need),points:curve.length,subsets,tried};
}
export async function pin(a:Assembly,r:Study){
  const source=await releaseId(a.book);
  const evidence={
    ...summary(r),denominator:String(unit),units:r.units,time:r.time,
    predictions:r.predictions.map(row=>row.map(v=>[v.lo,v.hi])),
    stations:r.study.names,pairsByDesign:r.study.rows,choices:r.study.curve,
    optimum:r.study.full??null,possible:r.study.lower??null
  };
  const payload={format,source,plan:r.plan,external_action_authorized:false as const,evidence};
  return {...payload,expected:"fdg_"+await sha256Hex(canonicalJson(payload))};
}
export type File=Awaited<ReturnType<typeof pin>>;

function same(expected:unknown,actual:unknown):boolean{
  if(expected===actual)return true;
  if(!expected||!actual||typeof expected!=="object"||typeof actual!=="object"||
    Array.isArray(expected)!==Array.isArray(actual))return false;
  const keys=Object.keys(expected);
  return keys.length===Object.keys(actual).length&&keys.every(k=>Object.hasOwn(actual,k)
    &&same(Reflect.get(expected,k),Reflect.get(actual,k)));
}
export async function restore(a:Assembly,text:string){
  if(text.length>bytes||new TextEncoder().encode(text).length>bytes)fail("Choose a test plan under 256 KiB.");
  let raw:unknown;
  try{raw=JSON.parse(text);}catch{fail("Choose a Fabric1 test plan in JSON.");}
  const parsed=schema.safeParse(raw);
  if(!parsed.success)fail("Choose an intact Fabric1 test plan.");
  if(parsed.data.source!==await releaseId(a.book))fail("Use the original system revision for this plan.");
  const result=analyze(a,parsed.data.plan);
  const file=await pin(a,result);
  if(!same(file,raw))fail("The plan, calculated values or reference changed.");
  verifyOptimum(result);
  return {result,file};
}
