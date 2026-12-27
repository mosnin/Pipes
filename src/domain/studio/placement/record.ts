import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { releaseId } from "../release";
import { fail } from "../format";
import { defaultPlacement, edition, placementPatch, placementSchema } from "./spec";
import { place, type Assessment, type PlacementResult } from "./search";

export const placementId = z.string().regex(/^fp_[0-9a-f]{64}$/);
export const request = z.strictObject({
  source: z.string().regex(/^fs_[0-9a-f]{64}$/),
  spec: placementPatch.optional(), expected: placementId
});
export type Request = z.input<typeof request>;
const portable = request.extend({ format: z.literal(edition), spec: placementSchema });

export function solve(a: Assembly, patch?: unknown) {
  const change = placementPatch.safeParse(patch ?? {});
  if (!change.success) fail(change.error.issues[0]?.message ?? "Use placement settings.");
  return place(a, { ...defaultPlacement(a), ...change.data });
}

// Pin discrete conclusions, exact integer assignment and exclusions. Avoid
// fingerprinting platform-dependent roundoff in eigenvectors and residuals.
export async function receipt(a: Assembly, result: PlacementResult) {
  const source = await releaseId(a.book);
  const { system, spec, status, structural, initial, selected, all, certificate } = result;
  const digest = (item?: Assessment) => item && [item.selected, item.price, item.topology.matched,
    item.local.fine, item.local.coarse, item.losses.map((l) => [l.lost, l.matched, l.rank, l.eligible])];
  const expected = "fp_" + await sha256Hex(canonicalJson([edition, source, spec, status, system.arcs,
    system.uncertain, digest(initial), digest(structural), digest(selected), digest(all), certificate]));
  return { format: edition, source, spec, expected };
}

export async function reproduce(a: Assembly, input: Request) {
  const parsed = request.safeParse(input);
  if (!parsed.success) fail("Use the exact release, placement settings and expected review ID.");
  if (parsed.data.source !== await releaseId(a.book)) fail("Open the original model version before replaying.");
  const result = solve(a, parsed.data.spec);
  const evidence = await receipt(a, result);
  if (evidence.expected !== parsed.data.expected) fail("The placement changed. Review the source and settings again.");
  return { result, evidence };
}

export const maxFile = 245760;
export async function loadPlan(a: Assembly, text: string) {
  if (text.length > maxFile || new TextEncoder().encode(text).length > maxFile) fail("Use a placement file up to 240 KiB.");
  let data: unknown;
  try { data = JSON.parse(text); } catch { fail("Choose a JSON placement file."); }
  const parsed = portable.safeParse(data);
  if (!parsed.success) fail("Choose a Fabric1 placement file.");
  const { source, spec, expected } = parsed.data;
  return reproduce(a, { source, spec, expected });
}
