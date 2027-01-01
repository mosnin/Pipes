import { z } from "zod";
import { canonicalJson } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { releaseId } from "../release";
import { fail } from "../format";
import type { ResponseReport } from "./run";
import { planResponse, responseSchema, responseVersion, type ResponseSpec } from "./spec";

const source = z.string().regex(/^fs_[0-9a-f]{64}$/);
export const responseKey = z.string().regex(/^fr_[0-9a-f]{64}$/);
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const replayFile = z.strictObject({
  format: z.literal(responseVersion), source, id: responseKey, spec: responseSchema, expected: fingerprint
});
export type ReplayFile = z.output<typeof replayFile>;
export const responseBytes = 245760;

async function hash(value: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(value)));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
}

export async function pinResponse(a: Assembly, spec: ResponseSpec) {
  const source = await releaseId(a.book);
  const format = responseVersion;
  return { format, source, id: "fr_" + await hash({format, source, spec}) } as const;
}

export async function exportResponse(a: Assembly, report: ResponseReport): Promise<ReplayFile> {
  const { spec } = report.plan;
  const identity = await pinResponse(a, spec);
  const { summary, pattern, trials, replays, spectrum, changes } = report;
  // The replay token is an equality check, never a signature or permission.
  // The reader re-simulates the source. It accepts no externally supplied series.
  const expected = await hash({ id: identity.id, summary, pattern, trials, spectrum, changes,
    effects: replays.map(row => row.effects),
    traces: await hash([report.times, report.envelope, report.predicted, ...replays.map(row => row.values)]) });
  return { ...identity, spec, expected };
}

export async function readResponse(a: Assembly, text: string): Promise<ReplayFile> {
  if (text.length > responseBytes || new TextEncoder().encode(text).length > responseBytes)
    fail("Use a response file up to 240 KiB.");
  let input: unknown;
  try { input = JSON.parse(text); } catch { fail("Choose a JSON response file."); }
  const parsed = replayFile.safeParse(input);
  if (!parsed.success) fail("Choose a Fabric1 response replay file.");
  const { spec, source, id } = parsed.data;
  const pin = await pinResponse(a, spec);
  if (source !== pin.source) fail("Open the exact version of the original system before replaying.");
  if (id !== pin.id) fail("The response settings changed after export.");
  planResponse(a, spec);
  return parsed.data;
}

export function responseCSV(report: ResponseReport) {
  const { plan, replays, originals, times, envelope, predicted } = report;
  const outputs = plan.spec.outputs;
  // Only validated paths and finite numbers. Display titles never become cells.
  const fields = ["time", "local_envelope", "frozen_prediction", "joint_plus_norm", "joint_minus_norm",
    ...outputs.flatMap(({path}) => ["base.", "plus_change.", "minus_change.", "predicted_change."].map(s => s + path))];
  return [fields.join(","), ...times.map((t, k) => [
    t, envelope[k], predicted[k], replays[0].norm[k], replays[1].norm[k],
    ...outputs.flatMap(({scale}, j) => [originals[j][k], replays[0].values[j][k] * scale,
      replays[1].values[j][k] * scale, report.prediction[k][j] * scale])
  ].join(","))].join("\r\n") + "\r\n";
}
