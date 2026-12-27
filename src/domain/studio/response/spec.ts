import { z } from "zod";
import { control, type Assembly } from "../assemble";
import { address, identifier, BOUNDS, fail } from "../format";
import { unitOf } from "../evaluate";
import { scenario } from "../scenario";

export const responseVersion = "fabric1.response.v1";
const unit = z.string().max(80);
const scale = z.number().min(1e-12).max(1e15);
const channel = z.strictObject({ path: address, unit, scale });
export const responseSchema = z.strictObject({
  timeUnit: unit, at: z.number(),
  inputs: z.array(channel).min(1).max(8), outputs: z.array(channel).min(1).max(16),
  probe: z.number().min(.0001).max(1).default(.05),
  limit: scale.default(2), band: scale.default(.1), dwell: z.number().positive(),
  tolerance: z.number().min(.000001).max(.25).default(.02),
  settings: z.record(address, z.number()).refine(x => Object.keys(x).length <= 32, "Use up to 32 constants.").default({}),
  mix: z.union([z.literal("least-visible"), z.record(address, z.number().min(-1e15).max(1e15))]).optional(),
  exercise: identifier.optional()
});
export type ResponseSpec = z.output<typeof responseSchema>;
export type Channel = z.output<typeof channel>;

export function chooseChannel(a: Assembly, path: string, scale = 1): Channel {
  return { path, unit: unitOf(a, path), scale };
}

function cost(a: Assembly, n: number, exercise?: string, probe = .05) {
  const {start,stop,dt} = a.book.time;
  const script = exercise ? scenario(a, exercise) : undefined;
  const steps = Math.round((stop - start) / dt);
  const load = (steps + 1) * (script ? 1 + script.commands.length + script.couplings.length : 0);
  // Nominal and fine baseline, ± probe at two time steps, ± half probe at
  // the fine step, then ± the same frozen joint shock at both time steps.
  // For a single input the direction is known. At full-scale probing
  // the two signed trials are also the frozen replay pair.
  const fixed = n === 1 && probe === 1 ? 1 : 3;
  const coarse = fixed + 2 * n;
  const fine = fixed + 4 * n;
  return { steps, runs: coarse + fine, work: (coarse + 2 * fine) * Math.max(a.work, load) };
}

export function defaultResponse(a: Assembly, exercise?: string): ResponseSpec {
  const { start, stop, dt, unit: timeUnit } = a.book.time;
  const scores: Record<string, number> = {
    "motor.armature.current": 3, "shaft.omega": 4, "control.regulator.memory": .02,
    "sales.pipeline": 10, "accounts.customers": 10, "support.queue.pending": 10,
    "budget.cash": 2500, "team.staff": .5, "rack.body.stored": .3,
    "replica.bad": .02, "replica.good": .1, "replica.mistakes": .005, "replica.verified": 1,
    "market.store.orders": 10, "market.depot.orders": 10,
    "sourcing.factory.orders": 10, "sourcing.supplier.orders": 10
  };
  const all = [...a.variables.values()].filter(v => v.part.kind === "stock").map(v => v.path);
  const named = Object.keys(scores).filter(p => all.includes(p));
  const order = [...named, ...all.filter(p => !named.includes(p))];
  let n = Math.min(4, order.length);
  while (n > 1 && cost(a, n, exercise).work > BOUNDS.studyWork) n--;
  const steps = Math.round((stop - start) / dt);
  const time = a.book.root === "supply" ? 2 : a.book.root === "company" ? 6 : (stop - start) * .25;
  const at = start + dt * Math.max(0, Math.min(steps - 1, Math.round(time / dt)));
  const inputs = order.slice(0, n).map(p => chooseChannel(a, p, scores[p] ?? 1));
  return { inputs, outputs: inputs.map(x => ({...x})), timeUnit, at,
    probe: n === 1 && cost(a, n, exercise).work > BOUNDS.studyWork ? 1 : .05, tolerance: .02, limit: 2, band: .1,
    dwell: dt * Math.max(1, Math.round(steps / 16)), settings: {}, ...(exercise ? {exercise} : {}) };
}

export function planResponse(a: Assembly, input: unknown) {
  if (![...a.variables.values()].some(v => v.part.kind === "stock"))
    fail("Response analysis requires a stock. Add a stock or choose a model with continuous state.");
  const result = responseSchema.safeParse(input);
  if (!result.success) fail("Response setup · " + result.error.issues.slice(0, 3).map(e => e.path.join(".") + " " + e.message).join(", "));
  const spec = result.data;
  const { start, dt, unit, stop } = a.book.time;
  const { inputs, outputs, at, exercise, dwell } = spec;
  control(a, spec.settings);
  if (unit !== spec.timeUnit) fail("Choose time in " + unit + ".");
  if (spec.band >= spec.limit) fail("Set a recovery band below the peak limit.");
  const tick = Math.round((at - start) / dt);
  const { steps, runs, work } = cost(a, inputs.length, exercise, spec.probe);
  if (!Number.isSafeInteger(tick) || tick < 0 || tick >= steps || Math.abs(tick - (at - start) / dt) > 1e-7)
    fail("Place the shock on a model sample before the end.");
  if (dwell > stop - at + dt * 1e-7) fail("Leave enough time to observe the recovery window.");
  if (steps * 2 > 20000 || 2 * a.work > BOUNDS.samples || work > BOUNDS.studyWork)
    fail("Reduce the number of shock sources or shorten the run. Both time steps must fit the simulation work limit.");
  for (const list of [inputs, outputs]) {
    if (new Set(list.map(s => s.path)).size !== list.length) fail("Use each path once in each list.");
    for (const channel of list) {
      const path = channel.path;
      const v = a.variables.get(path)?.part;
      if (list === inputs && v?.kind !== "stock") fail("Only a stock can receive a shock. Check " + path + ".");
      if (!v || v.kind === "cloud" || v.kind === "constant") fail("Select a computed signal for " + path + ".");
      if (unitOf(a, path) !== channel.unit) fail("Check the measurement unit of " + path + ".");
    }
  }
  if (spec.mix !== undefined) {
    if (inputs.length < 2) fail("Select at least two sources to change the mix.");
    const mix = spec.mix;
    if (typeof mix === "object") {
      if (Object.keys(mix).length !== inputs.length || inputs.some(c => !Object.hasOwn(mix, c.path)))
        fail("Use one weight for each source in the mix.");
      if (!Object.values(mix).some(v => Math.abs(v) >= 1e-12)) fail("Give at least one source a nonzero weight of magnitude 1e-12 or larger.");
    }
  }
  for (const {part} of a.variables.values()) {
    const formula = "equation" in part ? part.equation : "rule" in part ? part.rule : "";
    if (/\brandom\s*\(/i.test(formula))
      fail("Replace random forcing with a fixed trace. The random stream would change with the time step.");
  }
  const matched = inputs.length === outputs.length &&
    inputs.every(x => outputs.some(y => y.path === x.path && y.scale === x.scale));
  return { spec, matched, tick, steps, runs, work };
}
export type ResponsePlan = ReturnType<typeof planResponse>;
