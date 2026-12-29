import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {checkTransfer} from "@/domain/cloud/shared-text";
import {assemble,type Assembly} from "../assemble";
import {sameContent} from "../composition";
import {coolingYard} from "../examples/cooling-yard";
import {fail} from "../format";
import {releaseId} from "../release";
import {defaults,requestSchema,type Request} from "./compile";
import {compute,materialize} from "./study";

export const format="fabric1.wiring.v1";
export const maxBytes=3*1024*1024;
export const digest=z.string().regex(/^fw_[0-9a-f]{64}$/);
export const checkedId=z.string().regex(/^fs_[0-9a-f]{64}$/);

export function starting(a:Assembly,scope=""):Request{
  const values=defaults(a,scope);
  if(scope!==""||a.book.root!=="yard"||!sameContent(a.book,assemble(coolingYard()).book))return values;
  return {...values,objective:{reading:3,direction:"min"},loads:[{"north.load":42},{"east.load":24},{"west.load":14}]};
}

export async function certify(a:Assembly,request:Request,progress?:(done:number,total:number)=>void){
  const study=compute(a,request,progress);
  const result={format,source:await releaseId(a.book),...study,external_action_authorized:false as const};
  const text=canonicalJson(result);
  if(new TextEncoder().encode(text).length>2*1024*1024)fail("Reduce the search limit to keep the report under 2 MiB.");
  return {...result,expected:"fw_"+await sha256Hex(text)};
}
export type Proof=Awaited<ReturnType<typeof certify>>;

export function draft(a:Assembly,proof:Proof,rank:number){
  const item=proof.candidates.find(c=>c.rank===rank);
  if(item?.status!=="pass")fail("Only a passing layout from the current study can be drafted.");
  return materialize(a,proof.request,rank);
}

export const select=z.strictObject({
  request:requestSchema.optional(),expected:digest,rank:z.number().int().min(0)
});

export async function preview(a:Assembly,selection:z.output<typeof select>){
  const report=await certify(a,selection.request??starting(a));
  if(report.expected!==selection.expected)fail("The source or study changed. Repeat the search.");
  const book=draft(a,report,selection.rank);
  const checked=await releaseId(book);
  if(checked===report.source)fail("The proposed wiring made no change.");
  return {book,checked,report};
}

export async function save(a:Assembly,raw:unknown){
  const v=select.extend({checked:checkedId}).safeParse(raw);
  if(!v.success)fail("Provide the reviewed wiring rank and checked candidate.");
  const response=await preview(a,v.data);
  if(response.checked!==v.data.checked)fail("The reviewed candidate no longer matches this wiring.");
  return response.book;
}

export function exportStudy(a:Assembly,proof:Proof){
  checkTransfer(a.book);
  const text=JSON.stringify({format,book:a.book,proof});
  if(new TextEncoder().encode(text).length>maxBytes)fail("Choose fewer tests to keep the file under 3 MiB.");
  return text;
}

export async function reopen(text:string,progress?:(done:number,total:number)=>void){
  if(new TextEncoder().encode(text).length>maxBytes)fail("Choose a wiring study up to 3 MiB.");
  const f=z.strictObject({format:z.literal(format),book:z.unknown(),proof:z.record(z.string(),z.unknown())}).safeParse(JSON.parse(text));
  if(!f.success)fail("Open an exported wiring study.");
  checkTransfer(f.data.book);
  const model=assemble(f.data.book);
  const q=requestSchema.safeParse(f.data.proof.request);
  if(!q.success)fail("The wiring request is invalid.");
  const proof=await certify(model,q.data,progress);
  if(!sameContent(f.data.proof,proof))fail("The study, system or results do not match the replay.");
  return {model,proof};
}
