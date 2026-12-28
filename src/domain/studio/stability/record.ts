import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {applySettings} from "../composition";
import {fail} from "../format";
import {plain} from "../invariance/record";
import {releaseId} from "../release";
import {analyze,planSchema,type Analysis} from "./solve";
import {confirm} from "./trace";

export const reference=z.string().regex(/^fst_[0-9a-f]{64}$/);
export const proposal=z.strictObject({plan:planSchema,expected:reference});
const stored=proposal.extend({
  format:z.literal("fabric1.stability.v1"),source:z.string().regex(/^fs_[0-9a-f]{64}$/),
  external_action_authorized:z.literal(false)
});
export type File=z.output<typeof stored>;
export const bytes=2*1024*1024;
export async function pin(a:Assembly,report:Analysis):Promise<File>{
  const source=await releaseId(a.book);
  const expected="fst_"+await sha256Hex(canonicalJson({source,report:plain(report)}));
  return {format:"fabric1.stability.v1",source,expected,plan:report.plan,external_action_authorized:false};
}
export function certificate(file:File,report:Analysis){
  return {...file,analysis:plain(report)};
}
export async function restore(a:Assembly,text:string){
  if(new TextEncoder().encode(text).length>bytes)fail("Use a stability replay under 2 MiB.");
  const raw:unknown=JSON.parse(text);
  const read=stored.extend({analysis:z.record(z.string(),z.unknown()).optional()}).safeParse(raw);
  if(!read.success)fail("Open a stability replay or certificate.");
  const {source,plan,analysis}=read.data;
  if(source!==await releaseId(a.book))fail("Open the same system version as this stability file.");
  const report=analyze(a,plan);
  const file=await pin(a,report);
  if(canonicalJson(analysis?certificate(file,report):file)!==canonicalJson(raw))fail("The stability file or calculation changed.");
  return {file,report};
}

export function eligible(report:Analysis){
  return report.plan.scope===""&&!report.plan.keep&&report.selected.growing+report.selected.axis===0
    &&Object.keys(report.plan.settings).length>0;
}
// The reviewed setting is applied only to a new version. Compare the saved
// equations to the exact matrix and offset, and check the simulator again.
export async function propose(a:Assembly,input:z.output<typeof proposal>){
  const r=analyze(a,input.plan);
  if((await pin(a,r)).expected!==input.expected)fail("Review the current stability result before keeping the setting.");
  if(!eligible(r))fail("Review a setting change on the full system with all modes decaying.");
  const next=assemble(applySettings(a,input.plan.settings));
  if(await releaseId(a.book)===await releaseId(next.book))fail("Change at least one setting before saving.");
  const checked=analyze(next,{});
  if(canonicalJson(plain([r.matrix,r.offset]))!==canonicalJson(plain([checked.matrix,checked.offset])))
    fail("The saved version disagrees with the reviewed dynamics.");
  confirm(next,checked);
  return next;
}
