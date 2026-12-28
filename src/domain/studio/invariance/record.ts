import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {applySettings} from "../composition";
import {fail} from "../format";
import {releaseId} from "../release";
import {inherited,declared} from "./declarations";
import {format,specification,type Limits} from "./model";
import {checkLimits,type Check} from "./solve";

export const checkId=z.string().regex(/^fo_[0-9a-f]{64}$/);
export const proposal=z.strictObject({expected:checkId,value:z.number()});
export const bytes=512*1024;
const stored=z.strictObject({
  format:z.literal(format),source:z.string().regex(/^fs_[0-9a-f]{64}$/),expected:checkId,
  inherited:z.boolean(),spec:specification,external_action_authorized:z.literal(false)
});
export type File=z.infer<typeof stored>;
export function plain<T>(x:T):unknown{return JSON.parse(JSON.stringify(x));}

export function resolve(a:Assembly,spec?:Limits,trial?:number){
  const original=declared(a);
  if(spec&&original)fail("Use the mounted declarations. Edit a copy to change a component limit.");
  const mounted=original?inherited(a):undefined;
  const plan=mounted?.spec??spec??fail("Declare operating limits on the components or supply a temporary specification.");
  if(trial!==undefined&&!plan.tune)fail("Choose a shared setting before comparing one value.");
  const selected=trial!==undefined?{...plan,settings:{...plan.settings,[plan.tune!.path]:trial}}:plan;
  return {result:checkLimits(a,selected),inherited:original,declarations:mounted?.declarations??[]};
}

export async function pin(a:Assembly,r:Check):Promise<File>{
  const source=await releaseId(a.book);
  const hash=await sha256Hex(canonicalJson({source,result:plain(r)}));
  return {format,source,expected:"fo_"+hash,inherited:declared(a),spec:r.spec,external_action_authorized:false};
}
export async function restore(a:Assembly,text:string){
  if(text.length>bytes||new TextEncoder().encode(text).length>bytes)fail("Choose an operating limits file up to 512 KiB.");
  let data:unknown;
  try{data=JSON.parse(text);}catch{fail("Choose a JSON operating limits file.");}
  const f=stored.safeParse(data);
  if(!f.success)fail("Choose a Fabric1 operating limits replay file.");
  if(f.data.source!==await releaseId(a.book)||f.data.inherited!==declared(a))
    fail("Open the same system version that was checked.");
  const spec=f.data.spec;
  const resolved=f.data.inherited?resolve(a,undefined,spec.tune?spec.settings[spec.tune.path]:undefined):resolve(a,spec);
  const fresh=await pin(a,resolved.result);
  if(canonicalJson(fresh)!==canonicalJson(f.data))fail("The replay differs from this operating study. Check the settings and limits.");
  return resolved;
}

export async function proposed(a:Assembly,q:z.infer<typeof proposal>){
  if(!declared(a))fail("Save the operating limits on the system first.");
  const {result:r}=resolve(a,undefined,q.value);
  if((await pin(a,r)).expected!==q.expected)fail("Check this exact value again before preparing a revision.");
  if(r.status!=="holds"||!r.window?.possible)fail("The requested setting does not meet every declared operating limit.");
  const next=assemble(applySettings(a,{[r.window.path]:q.value}));
  const installed=resolve(next).result;
  if(installed.status!=="holds"||installed.window?.x.cmp(r.window.x)!==0)
    fail("The installed version does not reproduce the selected setting.");
  return next;
}
