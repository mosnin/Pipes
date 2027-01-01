import { LIMITS } from "@/domain/dynamics/types";
import { fail, type Book } from "../format";

type Clock = Book["time"];

/**
 * Seek the coarsest common refinement, including for user-entered decimal
 * clocks. Search is bounded by the maximum number of host integration steps.
 * Reject near-coincidences that can accumulate into a displaced sample.
 */
export function commonGrid(host: Clock, converted: Clock) {
  const steps = Math.round((host.stop - host.start) / host.dt);
  if (![host.dt, converted.dt, host.start, host.stop, converted.start, converted.stop].every(Number.isFinite)
    || !(host.dt > 0 && converted.dt > 0 && steps > 0 && steps <= LIMITS.steps)
    || host.unit !== converted.unit)
    fail("Convert both clocks to the same positive unit and finite window.");
  if (Math.abs(host.start - converted.start) > Math.min(host.dt, converted.dt) * 1e-9)
    fail("Align the start of each simulation. The library does not reset a component's initial time.");
  const ratio = converted.dt / host.dt;
  for (let h = 1; h * steps <= LIMITS.steps; h++) {
    const native = ratio * h;
    const ticks = Math.round(native);
    if (!(ticks > 0) || !Number.isSafeInteger(ticks) || Math.abs(native - ticks) > 1e-8) continue;
    const dt = host.dt / h;
    if (Math.abs(converted.dt - ticks * dt) * Math.max(1, Math.ceil(h * steps / ticks)) > 1e-7 * dt) continue;
    return {
      host: h, component: ticks, dt, steps: h * steps, originalSteps: steps,
      covered: Math.floor(h * steps / ticks),
      window: Math.abs(host.stop - converted.stop) < dt * 1e-8
        ? "same" as const : host.stop < converted.stop ? "shorter" as const : "longer" as const
    };
  }
  fail("No common step fits " + LIMITS.steps.toLocaleString("en-US") + " parent steps. Shorten the parent window or review its step.");
}
