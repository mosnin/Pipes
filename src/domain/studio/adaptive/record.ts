import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {adaptiveSchema,fail} from "../format";
import {declared} from "../invariance/declarations";
import {specification,type Limits} from "../invariance/model";
import {plain} from "../invariance/record";
import {releaseId} from "../release";
import {format} from "./partition";
import {synthesize,type Policy} from "./search";

export const policyId=z.string().regex(/^fmp_[0-9a-f]{64}$/);
export const proposedDesign=z.strictObject({expected:policyId,design:adaptiveSchema});
const stored=z.strictObject({
  format:z.literal(format),source:z.string().regex(/^fs_[0-9a-f]{64}$/),expected:policyId,
  design:adaptiveSchema,spec:specification.optional(),external_action_authorized:z.literal(false)
});
export type File=z.infer<typeof stored>;
export const bytes=512*1024;
const signature=async(p:Policy)=>sha256Hex(canonicalJson(plain(p)));

export async function pin(a:Assembly,p:Policy,spec?:Limits):Promise<File>{
  const source=await releaseId(a.book);
  const hash=await sha256Hex(canonicalJson({source,...(spec?{spec}:{}),result:await signature(p)}));
  return {format,source,expected:"fmp_"+hash,design:p.design,...(spec?{spec}:{}),external_action_authorized:false};
}
export async function restore(a:Assembly,text:string){
  if(text.length>bytes||new TextEncoder().encode(text).length>bytes)fail("Use a replay file up to 512 KiB.");
  let data:unknown;
  try{data=JSON.parse(text);}catch{fail("Choose a JSON policy replay.");}
  const parsed=stored.safeParse(data);
  if(!parsed.success)fail("Choose a Fabric1 measurement policy replay.");
  const f=parsed.data;
  if(f.source!==await releaseId(a.book))fail("Open the same system version that was checked.");
  const policy=synthesize(a,f.design,f.spec);
  const file=await pin(a,policy,f.spec);
  if(canonicalJson(file)!==canonicalJson(f))fail("This replay differs from the checked policy.");
  return {policy,file};
}

// Only the design is versioned. No chosen command, live observations
// or synthesized tree is ever installed as a constant on a component.
export async function propose(a:Assembly,input:z.infer<typeof proposedDesign>){
  if(!declared(a))fail("Save the operating limits on the system first.");
  const policy=synthesize(a,input.design);
  if((await pin(a,policy)).expected!==input.expected)fail("Review the measurement policy for this version again.");
  if(!policy.nodes.length)fail("The measurement plan has no covering decision tree.");
  const next=assemble({...a.book,adaptive:policy.design});
  if(await signature(synthesize(next))!==await signature(policy))fail("The saved system did not reproduce the same policy.");
  return next;
}
