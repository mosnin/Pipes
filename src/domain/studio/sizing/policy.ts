import {z} from "zod";
import {address,identifier,MAX_QUANTITY,fail} from "../format";

export const SIZING="fabric1.sizing.v1";
export const LIMITS={joins:3_000_000,states:120_000,width:32_768,levels:4096};
const amount=z.number().int().min(0).max(MAX_QUANTITY);
const scalar=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const merge=z.enum(["sum","max","min"]);
export type Merge=z.infer<typeof merge>;
const source=z.union([
  z.strictObject({constant:address}),
  z.strictObject({reservation:identifier}),
  z.strictObject({price:z.literal(true)}),
  z.strictObject({table:z.array(z.strictObject({
    option:z.union([z.literal(""),identifier]),path:address.optional(),value:amount
  })).min(1).max(160)})
]);
const field=z.strictObject({
  id:identifier,unit:z.string().trim().min(1).max(80),source,combine:merge
});
const rule=z.strictObject({
  path:z.union([z.literal(""),address]),field:identifier,
  min:scalar.optional(),max:scalar.optional(),combine:merge.optional(),
  export:z.enum(["surplus","slack"]).optional()
});
export const policySchema=z.strictObject({
  fields:z.array(field).min(1).max(8),rules:z.array(rule).min(1).max(192),
  axis:z.strictObject({field:identifier,direction:z.enum(["min","max"])}).optional()
});
export const rankSchema=z.string().regex(/^(0|[1-9][0-9]{0,71})$/);
export const sizingSchema=z.strictObject({policy:policySchema,rank:rankSchema});
export type Policy=z.infer<typeof policySchema>;
export type Rule=z.infer<typeof rule>;
export type Field=z.infer<typeof field>;
export type Sizing=z.infer<typeof sizingSchema>;
export function readPolicy(input:unknown) {
  const result=policySchema.safeParse(input);
  if(!result.success)fail("Check sizing rules. "+result.error.issues.slice(0,2).map(i=>i.path.join(".")+" "+i.message).join(", "));
  const p=result.data;
  if(JSON.stringify(p).length>48000)fail("Use a smaller sizing policy.");
  const ids=new Set<string>();
  const fixed=new Set<string>();
  const seen=new Set<string>();
  for(const f of p.fields){
    if(ids.has(f.id))fail("Duplicate sizing field "+f.id+".");
    ids.add(f.id);
    if("price" in f.source||"reservation" in f.source){
      fixed.add(f.id);
      if(f.combine!=="sum")fail("Use sum for price or reservation. Resource exclusivity comes from the model.");
    }
  }
  const used=new Set<string>();
  if(p.axis)used.add(p.axis.field);
  for(const r of p.rules){
    used.add(r.field);
    const key=r.path+"|"+r.field;
    if(seen.has(key))fail("Use a single rule for "+r.field+" at "+(r.path||"the root")+".");
    seen.add(key);
    if(r.min===undefined&&r.max===undefined&&!r.combine)fail("Specify a bound or an operation for "+r.field+".");
    if(r.min!==undefined&&r.max!==undefined&&r.min>r.max)fail("The minimum exceeds the maximum for "+r.field+".");
    if(fixed.has(r.field)&&(r.export||r.combine))fail("Keep the original unit and aggregation for price and reservation.");
    if(r.export==="surplus"&&r.min===undefined)fail("Set a minimum to return the surplus.");
    if(r.export==="slack"&&r.max===undefined)fail("Set a maximum to return the unused amount.");
  }
  for(const k of used)if(!ids.has(k))fail("Unknown sizing field "+k+".");
  for(const k of ids)if(!used.has(k))fail("Set a rule or an axis for "+k+".");
  return p;
}

export function within(value:number,r?:Rule){
  return (r?.min===undefined||value>=r.min)&&(r?.max===undefined||value<=r.max);
}
export function exportsValue(value:number,r?:Rule){
  return r?.export==="surplus"?value-r.min!:r?.export==="slack"?r.max!-value:value;
}
export function combine(x:number,y:number,operation:Merge) {
  if(operation==="sum")return x+y;
  return operation==="min"?Math.min(x,y):Math.max(x,y);
}
export function safe(n:number) {
  return Number.isSafeInteger(n)?n:fail("Sizing needs safe integer amounts. Choose coarser units.");
}
