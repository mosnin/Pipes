import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { assemble, type Assembly } from "../assemble";
import { fail, recourseSchema } from "../format";
import { plain } from "../invariance/record";
import { releaseId } from "../release";
import { search, type Search } from "./search";

export const id=z.string().regex(/^frc_[0-9a-f]{64}$/);
export const choice=z.string().regex(/^s[01]{0,5}$/);
export const proposal=z.strictObject({
  expected:id, plan:recourseSchema.optional(), inspect:choice.optional()
});
const stored=z.strictObject({
  format:z.literal("fabric1.signal-plan.v1"), source:z.string().regex(/^fs_[0-9a-f]{64}$/),
  expected:id, plan:recourseSchema, inspect:choice, external_action_authorized:z.literal(false)
});
export type File=z.output<typeof stored>;
export const bytes=512*1024;

export function certificate(s:Search, tie=false) {
  const {matrix:m, solution:r}=s;
  if (tie && r.status!=="optimal") fail("Only feasible plans have a second certificate.");
  const rows=tie && r.status==="optimal" ? [...m.rows,r.cap] : m.rows;
  return {format:"fabric1.joint-certificate.v1", controls:m.columns,
    costs:tie?m.mean:m.objective, rows:rows.map(({id,a,b})=>({id,a,b})),
    answer:tie && r.status==="optimal"?r.secondary:r.answer, external_action_authorized:false};
}
const hash=(v:unknown)=>sha256Hex(canonicalJson(plain(v)));
async function fingerprint(s:Search) {
  return hash({ plan:s.plan, trials:s.trials, inspect:s.trial.key, winner:s.winner?.key,
    matrix:await hash(certificate(s)), cells:s.matrix.cells, rules:s.matrix.rules,
    tie:s.solution.secondary, decimal:s.decimal });
}
export async function pin(a:Assembly,s:Search):Promise<File> {
  const source=await releaseId(a.book);
  const expected="frc_"+await hash({source,result:await fingerprint(s)});
  return {format:"fabric1.signal-plan.v1",source,expected,plan:s.plan,
    inspect:s.trial.key,external_action_authorized:false};
}
export async function restore(a:Assembly,text:string) {
  if (text.length>bytes || new TextEncoder().encode(text).length>bytes)
    fail("Use a signal replay up to 512 KiB.");
  let input:unknown;
  try { input=JSON.parse(text); } catch { fail("Choose a JSON replay file."); }
  const parsed=stored.safeParse(input);
  if (!parsed.success) fail("Choose a Fabric1 signal replay file.");
  const file=parsed.data;
  if (file.source!==await releaseId(a.book)) fail("Open the original system version for this replay.");
  const result=search(a,file.plan,file.inspect);
  if (canonicalJson(await pin(a,result))!==canonicalJson(file))
    fail("The signals, subscriptions or results changed.");
  return {file,result};
}

// A proposal records the design search space. No command or recent
// measurement is copied into a component when saving it.
export async function propose(a:Assembly,input:z.output<typeof proposal>) {
  const s=search(a,input.plan,input.inspect);
  if ((await pin(a,s)).expected!==input.expected) fail("Review the current signal plan before saving.");
  const next=assemble({...a.book,recourse:s.plan});
  if (await fingerprint(s)!==await fingerprint(search(next,undefined,s.trial.key)))
    fail("The saved signal plan did not reproduce the same result.");
  return next;
}