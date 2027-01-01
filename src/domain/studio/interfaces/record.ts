import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { releaseId } from "../release";
import { assess, settings, type Report } from "./model";
import { extractProof } from "./proof";

export const bytes = 3 * 1024 * 1024;
export const reference = z.string().regex(/^fip_[0-9a-f]{64}$/);
export const proposal = z.strictObject({ plan: settings, expected: reference });
const format = "fabric1.interface.v1";
const envelope = z.strictObject({
  format: z.literal(format), source: z.string().regex(/^fs_[0-9a-f]{64}$/),
  candidateSource: z.string().regex(/^fs_[0-9a-f]{64}$/),
  plan: settings, proof: z.unknown(), expected: reference, external_action_authorized: z.literal(false)
});
export async function pin(a: Assembly, report: Report, candidate = a) {
  const proof = extractProof(report.result);
  if (!proof) return;
  const source = await releaseId(a.book);
  const packet = {
    format, source, candidateSource: candidate === a ? source : await releaseId(candidate.book),
    plan: report.request, proof, external_action_authorized: false as const,
  };
  const json = canonicalJson(packet);
  if (new TextEncoder().encode(json).length > bytes - 512) return;
  return { ...packet, expected: "fip_" + await sha256Hex(json) };
}
export type File = NonNullable<Awaited<ReturnType<typeof pin>>>;

// Always derive a new proof from the referenced versions before reading any
// state index from a file. Do not run a solver on user-provided matrices.
export async function replay(a: Assembly, raw: string, candidate = a) {
  if (raw.length > bytes || new TextEncoder().encode(raw).length > bytes) fail("Keep interface evidence below 3 MiB.");
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return fail("Choose a JSON comparison file."); }
  const parsed = envelope.safeParse(data);
  if (!parsed.success) return fail("Choose an exported interface comparison.");
  const item = parsed.data;
  if (item.source !== await releaseId(a.book) || item.candidateSource !== await releaseId(candidate.book)) {
    fail("Open the same source versions before checking this file.");
  }
  const report = assess(a, item.plan, candidate);
  const file = await pin(a, report, candidate);
  // Proof rows are a flat, ordered index set. Compare a stable packet even
  // for noncanonical input order, with an explicit depth bound before hashing.
  const stack = [{ record: data, depth: 0 }];
  while (stack.length) {
    const { record, depth } = stack.pop()!;
    if (depth > 8) fail("Invalid interface evidence.");
    if (record && typeof record === "object") {
      for (const v of Object.values(record)) stack.push({ record:v, depth:depth+1 });
    }
  }
  if (!file || canonicalJson(file) !== canonicalJson(data)) return fail("The comparison record does not match the reconstructed proof.");
  return { report, file };
}
