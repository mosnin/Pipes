import {z} from "zod";
import {canonicalJson, sha256Hex} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {capacity} from "../capacity";
import {address, fail, identifier, MAX_QUANTITY} from "../format";
import {releaseId} from "../release";
import {project, solve, type Query} from "./solve";

export const format = "fabric1.allowance.v1";
export const maxBytes = 1024 * 1024;
export const requestSchema = z.strictObject({
  pool: identifier, path: z.union([z.literal(""), address]),
  copies: z.enum(["one", "definition"]), change: z.enum(["replace", "increase"]),
  ask: z.number().int().min(0).max(MAX_QUANTITY).optional()
});

export async function certify(a: Assembly, request: Query) {
  const pool = capacity(a).find(d => d.id === request.pool) ?? fail("Choose an installed resource.");
  const plan = project(a, pool, request);
  const result = solve(plan);
  const record = {
    format, source: await releaseId(a.book), plan, result,
    draft_only: true, external_action_authorized: false
  } as const;
  // Bind the normalized request, source and full evidence, not the host's
  // execution engine. The same file can be rechecked without WebAssembly.
  const content = canonicalJson(record);
  if (new TextEncoder().encode(content).length > maxBytes - 128)
    fail("The allowance report exceeds 1 MiB.");
  return {...record, expected: "fa_" + await sha256Hex(content)};
}
export type Receipt = Awaited<ReturnType<typeof certify>>;

export async function verify(a: Assembly, text: string) {
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
    fail("Choose an allowance report under 1 MiB.");
  let doc;
  try { doc = JSON.parse(text); } catch { fail("Choose a JSON allowance report."); }
  if (doc?.format !== format || typeof doc?.expected !== "string") fail("Choose a Fabric1 allowance report.");
  if (doc.source !== await releaseId(a.book)) fail("Open the system revision used in this report.");
  const parsed = requestSchema.safeParse(doc?.plan?.request);
  if (!parsed.success) fail("The stored request is invalid.");
  const current = await certify(a, parsed.data);
  // Compare to a fresh reconstruction. Do not evaluate the supplied tree,
  // accept an unverified digest or let deeply nested data drive recursion.
  if (current.expected !== doc.expected || !identical(current, doc)) fail("The report differs from the current calculation.");
  return current;
}

function identical(trusted: unknown, input: unknown): boolean {
  if (trusted === input) return true;
  if (!trusted || !input || typeof trusted !== "object" || typeof input !== "object" ||
      Array.isArray(trusted) !== Array.isArray(input)) return false;
  const keys = Object.keys(trusted);
  if (Object.keys(input).length !== keys.length) return false;
  return keys.every(k => Object.hasOwn(input,k) &&
    identical((trusted as Record<string,unknown>)[k], (input as Record<string,unknown>)[k]));
}
