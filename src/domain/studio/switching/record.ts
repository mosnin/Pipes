import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {fail,switchingSchema} from "../format";
import {releaseId} from "../release";
import {assess,type Report} from "./assess";
import {scopeSchema} from "./model";

export const bytes=2*1024*1024;
export const reference=z.string().regex(/^fsw_[0-9a-f]{64}$/);
export const proposal=z.strictObject({plan:switchingSchema,expected:reference});
const stored=proposal.extend({format:z.literal("fabric1.switching.v1"),scope:scopeSchema,
  source:z.string().regex(/^fs_[0-9a-f]{64}$/),external_action_authorized:z.literal(false)});
export type File=z.output<typeof stored>;
export function encode(input:unknown){
  return JSON.stringify(input,(_,v)=>typeof v==="bigint"?String(v):v);
}
export function plain(value:unknown):unknown{return JSON.parse(encode(value));}
export async function pin(a:Assembly,r:Report):Promise<File>{
  const source=await releaseId(a.book);
  const expected="fsw_"+await sha256Hex(canonicalJson({source,analysis:plain(r)}));
  return {format:"fabric1.switching.v1",plan:r.plan,scope:r.scope,source,expected,external_action_authorized:false};
}
export function certificate(file:File,result:Report){
  return {...file,analysis:plain(result)};
}
export async function restore(a:Assembly,text:string){
  if(text.length>bytes||new TextEncoder().encode(text).length>bytes)fail("Open a switching file up to 2 MiB.");
  const raw:unknown=JSON.parse(text);
  const checked=stored.extend({analysis:z.record(z.string(),z.unknown()).optional()}).safeParse(raw);
  if(!checked.success)fail("Open a switching replay or certificate.");
  const {scope,plan,source,analysis}=checked.data;
  if(source!==await releaseId(a.book))fail("Open the same system version before checking the handoffs.");
  const result=assess(a,{plan,scope}),file=await pin(a,result);
  if(canonicalJson(analysis?certificate(file,result):file)!==canonicalJson(raw))fail("The switching evidence or plan changed.");
  return {result,file};
}
export function eligible(a:Assembly,r:Report){
  return !r.scope&&!!r.energy&&(!a.book.switching||canonicalJson(r.plan)!==canonicalJson(a.book.switching));
}
export async function propose(a:Assembly,data:z.output<typeof proposal>){
  const r=assess(a,{plan:data.plan});
  if(data.expected!==(await pin(a,r)).expected)fail("Recheck the full system and the exact handoff plan before saving.");
  if(!eligible(a,r))fail("Choose a changed plan with verified decay at the root.");
  const next=assemble({...a.book,switching:r.plan});
  if(canonicalJson(plain(assess(next)))!==canonicalJson(plain(r)))fail("The saved switching policy did not reproduce the review.");
  return next;
}
