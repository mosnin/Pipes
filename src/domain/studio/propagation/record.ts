import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {checkTransfer} from "../../cloud/shared-text";
import {assemble,type Assembly} from "../assemble";
import {applySettings,sameContent} from "../composition";
import {releaseId} from "../release";
import {fail,propagationSchema,type Propagation} from "../format";
import type {Q} from "../invariance/fraction";
import {study,type Analysis} from "./study";

export const stamp=z.string().regex(/^fg_[0-9a-f]{64}$/);
const id=z.string().regex(/^fs_[0-9a-f]{64}$/);
export const format="fabric1.propagation.v1";
export const size=3*1024*1024;
export const choice=z.strictObject({expected:stamp,option:z.number().int().nonnegative().max(11)});
export type Choice=z.input<typeof choice>;

type Print<T>=T extends Q?string:T extends object?{[K in keyof T]:Print<T[K]>}:T;
export type Proof=Print<Analysis>&{expected:string;source:string;format:typeof format};
export type Stable=Extract<Proof,{mode:"response"}>;

export async function certify(a:Assembly):Promise<Proof>{
  const source=await releaseId(a.book);
  const analysis=study(a);
  const plain=JSON.parse(JSON.stringify(analysis)) as Print<Analysis>;
  const body={format,source,...plain};
  const text=canonicalJson(body);
  if(new TextEncoder().encode(text).length>2*1024*1024)
    fail("The propagation proof exceeds 2 MiB. Use a smaller model or fewer monitored states.");
  const expected="fg_"+await sha256Hex(text);
  return {...body,expected,format};
}

export async function review(original:Assembly,plan?:Propagation,selected?:Choice){
  const model=plan?assemble({...original.book,propagation:plan}):original;
  const before=await certify(model);
  if(!selected)return {proof:before,model};
  if(before.expected!==selected.expected)fail("The propagation study changed. Review the settings again.");
  if(before.mode!=="response")fail("Establish contraction before selecting a setting.");
  const change=before.options[selected.option];
  if(change?.value===undefined||!change.forecast||change.reason)
    fail("Select an option with a verified forecast.");
  const next=assemble(applySettings(model,{[change.path]:change.value}));
  const proof=await certify(next);
  if(proof.mode!=="response"||proof.status!=="within"||!sameContent(change.forecast,proof.env.bound)||
    !sameContent(proof.plan,before.plan)||!sameContent(proof.coordinates,before.coordinates)||
    next.controls.get(change.path)!==change.value)
    fail("The installed setting did not reproduce the forecast.");
  return {model:next,proof,before};
}

export const saving=z.strictObject({base:id,plan:propagationSchema.optional(),choice:choice.optional(),checked:stamp});
export async function proposal(a:Assembly,value:unknown){
  const parsed=saving.safeParse(value);
  if(!parsed.success)fail("Review a propagation plan or selected change against its current source before saving.");
  const item=parsed.data;
  if(!item.plan&&!item.choice)fail("Provide a revised plan or a selected change.");
  if(item.base!==await releaseId(a.book))fail("The original system changed.");
  const result=await review(a,item.plan,item.choice);
  if(result.proof.expected!==item.checked)fail("The propagation evidence changed. Review the candidate again.");
  if(result.proof.source===item.base)fail("No change to the plan or settings.");
  return result.model;
}

const report=z.strictObject({format:z.literal(format),book:z.unknown(),proof:z.unknown()});
export async function reopen(text:string){
  if(new TextEncoder().encode(text).length>size)fail("Use a propagation report up to 3 MiB.");
  const read=report.safeParse(JSON.parse(text));
  if(!read.success)fail("Choose an exported propagation report.");
  checkTransfer(read.data.book);
  const model=assemble(read.data.book);
  const proof=await certify(model);
  if(!sameContent(proof,read.data.proof))fail("The propagation file changed. Check the source model.");
  return {model,proof};
}
