import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {releaseId} from "../release";
import {compileResponse,request,type Model} from "./model";
import {checkLinks} from "./proof";
import {path,type Sheet} from "./span";

export const reference=z.string().regex(/^fqr_[0-9a-f]{64}$/);
const format="fabric1.response-check.v1";
const link=z.tuple([z.number().int().min(0).max(7),z.number().int().min(-1).max(511)]);
const header=z.strictObject({
  format:z.literal(format),source:z.string().regex(/^fs_[0-9a-f]{64}$/),
  expected:reference,plan:request.required(),external_action_authorized:z.literal(false)
});
export const bytes=512*1024;
export type Review=Model&{sheets:Sheet[]};
export function summary(r:Review){
  const results=r.sheets.flatMap((s,i)=>s.results.map((cell,j)=>({
    input:i,reading:j,witness:cell.first,changes:cell.first===null?null:s.rows[cell.first].changes,
    order:cell.first===null?null:s.rows[cell.first].order,
    fixed:cell.fixed.map(k=>k===null)
  })));
  const changed=results.filter(s=>s.witness!==null);
  return {
    verdict:changed.length?"different" as const:"match" as const,
    total:results.length,different:changed.length,onlyAfterSwitch:changed.filter(s=>s.changes).length,
    ranks:r.sheets.map(s=>s.ranks),results
  };
}
export function witness(r:Review,input:number,reading:number,k?:number){
  const sheet=r.sheets[input],cell=sheet?.results[reading];
  if(!cell)fail("Choose an input and reading from the plan.");
  if(k!==undefined&&!r.modes[k])fail("Select a listed regime.");
  const id=k===undefined?cell.first:cell.fixed[k];
  if(id===null)return null;
  const {left,right}=r.problem.readings[reading];
  const col=sheet.rows[id],l=col.vector[left],v=col.vector[right+r.left.length];
  return {
    id,changes:col.changes,order:col.order,left:String(l),right:String(v),gap:String(v.minus(l)),
    visits:path(sheet.rows,id).map(({mode,power})=>({mode:r.modes[mode].id,power}))
  };
}

// Source, interventions, exact result and derivations travel together.
// No sampled values, timing approximations or rights are in the digest.
export async function pin(a:Assembly,r:Review){
  const source=await releaseId(a.book);
  const payload={format,source,plan:r.plan,external_action_authorized:false as const,
    proof:r.sheets.map(s=>s.links),report:summary(r)};
  return {...payload,expected:"fqr_"+await sha256Hex(canonicalJson(payload))};
}
export type File=Awaited<ReturnType<typeof pin>>;
export async function restore(a:Assembly,text:string){
  if(text.length>bytes||new TextEncoder().encode(text).length>bytes)fail("Use a response check under 512 KiB.");
  let raw:unknown;
  try{raw=JSON.parse(text);}catch{fail("Choose a Fabric1 response check in JSON.");}
  const schema=header.extend({proof:z.array(z.array(link).max(512)).max(8),report:z.record(z.string(),z.unknown())});
  const read=schema.safeParse(raw);
  if(!read.success)fail("Choose an intact Fabric1 response check.");
  if(read.data.source!==await releaseId(a.book))fail("Use the system revision in the response check.");
  const m=compileResponse(a,read.data.plan);
  const verified=checkLinks(m.problem,read.data.proof);
  const result={...m,sheets:verified.sheets,work:{search:0,check:verified.work}};
  const file=await pin(a,result);
  // Avoid recursing into untrusted evidence when comparing structures.
  // The exact report has bounded depth. Reject any unrecognized fields.
  if(!same(file,raw))fail("The response check changed. Compare the original proof and reference.");
  return {result,file};
}

function same(expected:unknown,raw:unknown):boolean{
  if(expected===raw)return true;
  if(!expected||!raw||typeof expected!=="object"||typeof raw!=="object"||
    Array.isArray(expected)!==Array.isArray(raw))return false;
  const keys=Object.keys(expected);
  return keys.length===Object.keys(raw).length&&keys.every(k=>Object.hasOwn(raw,k)
    &&same(Reflect.get(expected,k),Reflect.get(raw,k)));
}
