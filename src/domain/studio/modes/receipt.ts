import {z} from "zod";
import {checkTransfer} from "@/domain/cloud/shared-text";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {sameContent} from "../composition";
import {address,fail} from "../format";
import {releaseId} from "../release";
import {analyze,identify,initial,planSettings,policyId,rotating} from "../wiring/contingency";
import {certify,checkedId,digest,maxBytes,starting} from "../wiring/record";
import {requestSchema} from "../wiring/compile";
import {modify,record} from "./compile";
import {compute,request} from "./study";

export const format="fabric1.installed.v1";
export const hash=z.string().regex(/^fm_[0-9a-f]{64}$/);
export const pin=z.strictObject({
  op:z.literal("record"),request:requestSchema.optional(),example:z.literal("rotation").optional(),
  expected:digest,policy:policyId,settings:planSettings.optional()
});
const remove=z.strictObject({op:z.literal("remove"),path:z.union([z.literal(""),address])});
export const change=z.discriminatedUnion("op",[pin,remove]);

// Recompute the precise candidate from this caller's source. A plan
// authorizes no actuation. Its stored declaration is dormant model data.
export async function preview(a:Assembly,edit:z.output<typeof change>){
  if(edit.op==="remove"){
    const book=modify(a,edit.path);
    return {book,checked:await releaseId(book),path:edit.path};
  }
  if(edit.example&&edit.request)fail("Choose a study or the rotating example.");
  const q=edit.example?rotating(a)??fail("Select the original cooling yard."):edit.request??starting(a);
  const proof=await certify(a,q);
  if(proof.expected!==edit.expected)fail("The measured wiring study changed.");
  const plan=analyze(a,proof,edit.settings??initial(q));
  if((await identify(proof,plan)).policy!==edit.policy)fail("The startup policy changed.");
  const book=record(a,proof,plan);
  return {book,checked:await releaseId(book),path:q.scope};
}

export async function save(a:Assembly,raw:unknown){
  const selected=z.strictObject({edit:change,checked:checkedId}).safeParse(raw);
  if(!selected.success)fail("Review the mode set before saving it.");
  const result=await preview(a,selected.data.edit);
  if(result.checked!==selected.data.checked)fail("The reviewed system changed.");
  return result.book;
}

export async function study(a:Assembly,raw:unknown={},progress?:(done:number,total:number)=>void){
  const value={format,source:await releaseId(a.book),...compute(a,raw,progress),external_action_authorized:false as const};
  const text=canonicalJson(value);
  if(new TextEncoder().encode(text).length>2*1024*1024)fail("Reduce the number of combinations per page.");
  return {...value,expected:"fm_"+await sha256Hex(text)};
}
export type Report=Awaited<ReturnType<typeof study>>;

export function pack(a:Assembly,report:Report){
  checkTransfer(a.book);
  const text=JSON.stringify({book:a.book,report,format});
  if(new TextEncoder().encode(text).length>maxBytes)fail("Keep the replay file under 3 MiB.");
  return text;
}

export async function reopen(text:string,progress?:(done:number,total:number)=>void){
  if(new TextEncoder().encode(text).length>maxBytes)fail("Select a file up to 3 MiB.");
  const input=z.strictObject({book:z.unknown(),report:z.record(z.string(),z.unknown()),format:z.literal(format)}).safeParse(JSON.parse(text));
  if(!input.success)fail("Select an exported installed modes study.");
  const {book,report}=input.data;
  checkTransfer(book);
  const current=assemble(book);
  const q=request.safeParse(report.request);
  if(!q.success)fail("The installed modes request changed.");
  const checked=await study(current,q.data,progress);
  if(!sameContent(checked,report))fail("These cases do not match the replay.");
  return {book:current.book,report:checked};
}
