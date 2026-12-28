import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { assemble, type Assembly } from "../assemble";
import { applySettings } from "../composition";
import { fail, jointSchema } from "../format";
import { plain } from "../invariance/record";
import { releaseId } from "../release";
import { pinsSchema } from "./model";
import { commands, study, type Study } from "./study";

export const id = z.string().regex(/^fjc_[0-9a-f]{64}$/);
export const proposal = z.strictObject({
  expected: id, design: jointSchema.optional(), pins: pinsSchema.optional(),
  save: z.enum(["design", "allocation"])
});
const stored = z.strictObject({
  format: z.literal("fabric1.joint-controls.v1"), source: z.string().regex(/^fs_[0-9a-f]{64}$/),
  expected: id, design: jointSchema, pins: pinsSchema, external_action_authorized: z.literal(false)
});
export type File = z.infer<typeof stored>;
export const bytes = 512 * 1024;

// The optional stand-alone proof refers to exactly the indexed, unshifted
// rows of the compiled matrix. Its verifier need not run the optimizer.
export function certificate(s: Study) {
  const { axes, costs, rows } = s.problem;
  return { format: "fabric1.joint-certificate.v1", controls: axes.map(q => q.path),
    costs, rows: rows.map(({ id, a, b }) => ({ id, a, b })), answer: s.answer,
    external_action_authorized: false };
}
const hash = (v: unknown) => sha256Hex(canonicalJson(plain(v)));
export async function pin(a: Assembly, s: Study): Promise<File> {
  const source = await releaseId(a.book);
  const { design, pins } = s.problem;
  const expected = "fjc_" + await hash({ source, design, pins, certificate: await hash(certificate(s)) });
  return { format: "fabric1.joint-controls.v1", source, expected, design, pins, external_action_authorized: false };
}
export async function restore(a: Assembly, text: string) {
  if (text.length > bytes || new TextEncoder().encode(text).length > bytes)
    fail("Use a joint controls replay file up to 512 KiB.");
  let input: unknown;
  try { input = JSON.parse(text); } catch { fail("Choose a JSON replay file."); }
  const parsed = stored.safeParse(input);
  if (!parsed.success) fail("Choose a Fabric1 joint controls replay.");
  const file = parsed.data;
  if (file.source !== await releaseId(a.book)) fail("Open the original system version for this replay.");
  const result = study(a, file.design, file.pins);
  if (canonicalJson(await pin(a, result)) !== canonicalJson(file))
    fail("The joint controls, pins or certificate differ from the checked version.");
  return { file, result };
}

export async function propose(a: Assembly, input: z.output<typeof proposal>) {
  const s = study(a, input.design, input.pins);
  if ((await pin(a, s)).expected !== input.expected) fail("Review this source, plan and set of pins again.");
  if (!s.best) fail("Resolve the conflict before saving this design.");
  if (input.save === "design" && Object.keys(s.problem.pins).length)
    fail("A pin is temporary. Clear pins before saving the design alone.");
  const cmd = commands(s);
  if (input.save === "allocation" && !cmd) fail("No decimal allocation passed the exact recheck.");
  const book = input.save === "allocation" ? applySettings(a, cmd!.settings) : structuredClone(a.book);
  book.definitions.find(d => d.id === book.root)!.joint = s.problem.design;
  const next = assemble(book);
  const checked = study(next, undefined, s.problem.pins);
  if (await hash(certificate(s)) !== await hash(certificate(checked)))
    fail("The next version did not reproduce the same joint certificate.");
  if (input.save === "allocation" && (checked.start.failures.length ||
    checked.start.values.some((v, i) => v.cmp(cmd!.result.values[i]))))
    fail("The saved settings differ from the rechecked commands.");
  return next;
}
