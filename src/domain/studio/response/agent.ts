import { z } from "zod";
import type { Assembly } from "../assemble";
import type { Settings } from "../evaluate";
import { fail } from "../format";
import { page } from "../agent";
import { at } from "./linear";
import { exportResponse, pinResponse, responseKey } from "./record";
import { defaultResponse, planResponse, responseSchema } from "./spec";
import { runResponse } from "./run";

const request = z.strictObject({
  spec: responseSchema.optional(), expected: responseKey.optional(),
  view: z.enum(["summary", "plan", "sources", "effects", "matrix", "trace", "trials", "events", "replay"]).default("summary"),
  sign: z.enum(["plus", "minus"]).optional(), index: z.number().int().nonnegative().optional()
});
export type ResponseRequest = {
  response: unknown; settings?: Settings; exercise?: string; events?: boolean; loop?: boolean; path?: string;
  samples?: number; offset?: number; limit?: number;
};
export async function responseSummary(a: Assembly, args: ResponseRequest) {
  const parsed = request.safeParse(args.response);
  if (!parsed.success) fail("Response request · " + parsed.error.issues.slice(0,3).map(e => e.path.join(".") + " " + e.message).join(", "));
  const {spec, view, sign, index, expected} = parsed.data;
  if (spec && (args.settings || args.exercise)) fail("Keep settings and exercise inside the response spec.");
  if (args.loop || args.events) fail("Inspect feedback separately. Use response view events for changed controller decisions.");
  if (index !== undefined && view !== "matrix") fail("Use index with the matrix view.");
  if (args.path && view !== "trace") fail("Use path with the trace view.");
  if (args.samples && view !== "trace") fail("Use samples with the trace view.");
  if (sign && !["effects","trace"].includes(view)) fail("Use sign with effects or trace.");
  const plan = planResponse(a, spec ?? {...defaultResponse(a, args.exercise), settings:args.settings ?? {}});
  const pin = await pinResponse(a, plan.spec);
  if (expected && pin.id !== expected) fail("The response plan or source changed. Inspect the plan again.");
  const {inputs, outputs} = plan.spec;
  if (view === "plan") return {...pin, ...plan};
  const output = args.path ? outputs.findIndex(c => c.path === args.path) : -1;
  if (args.path && output < 0) fail("Choose a watched path from response.spec.outputs.");
  if (index !== undefined && index > (plan.steps - plan.tick) * 2) fail("Select an index on the fine response clock.");
  const result = runResponse(a, plan.spec);
  const {summary, replays, pattern, times, singles} = result;
  const seen = replays[sign ? Number(sign === "minus") : summary.selected];
  const take = <T>(rows: T[]) => ({id:pin.id, ...page(rows, args.offset, args.limit)});
  switch (view) {
    case "replay": return exportResponse(a, result);
    case "sources": return take(inputs.map((c, i) => ({...c, coefficient: pattern[i], delta: pattern[i] * c.scale,
      isolatedGain: singles[i], localCoefficient: result.strongest[i], weakCoefficient: result.spectrum.at(-1)!.vector[i]})));
    case "effects": return {...take(seen.effects.map((row, j) => ({ ...row, unit: outputs[j].unit }))), sign: seen.sign};
    case "trials": return take(result.trials);
    case "events": return take(result.changes);
    case "matrix": {
      const k = index ?? result.peak;
      return { id: pin.id, index:k, time: times[k], inputs:inputs.map(x=>x.path), outputs:outputs.map(x=>x.path),
        byInput: at(result.columns,k), meanGramian: result.matrix, rms: result.spectrum, rank: summary.rank, floor:result.floor };
    }
    case "trace": {
      const n = Math.min(args.samples ?? 16, times.length);
      const columns = output < 0 ? ["index", "time", "envelope", "frozen", "joint"] :
        ["index", "time", "base", "predictedChange", "observedChange"];
      const samples = Array.from({length:n}, (_,i) => {
        const k = Math.round((times.length - 1) * i / (n - 1));
        return output < 0 ? [k, times[k], result.envelope[k], result.predicted[k], seen.norm[k]] :
          [k, times[k], result.originals[output][k], seen.sign * result.prediction[k][output] * outputs[output].scale,
            seen.values[output][k] * outputs[output].scale];
      });
      return {id:pin.id, sign:seen.sign, path:args.path, columns, samples,
        peak: output < 0 ? {time:seen.time, norm:seen.peak} : seen.effects[output] };
    }
    default: return { ...pin, scope: "Finite sampled response. Local peak and two signed replays of one direction. Other nonlinear interactions can be missed.",
      timeUnit: plan.spec.timeUnit, at: plan.spec.at, limit: plan.spec.limit, band: plan.spec.band,
      dwell:plan.spec.dwell, runs:plan.runs, inputs:inputs.length, outputs:outputs.length, ...summary,
      replays: replays.map(({sign, peak, time, last, over, firstOver, recovery, settled}) =>
        ({sign, peak, time, last, over, firstOver, recovery, settled})) };
  }
}
