/**
 * Names the shape a series traces: the behaviour modes of the glossary. It
 * reads turning points and how the rate of change itself changes, so it is a
 * description of the run, not a fit, and it says `unclassified` rather than
 * guess when a series matches none of the modes.
 */

export const BEHAVIOUR_MODES = [
  "equilibrium",
  "linear_growth",
  "linear_decline",
  "growth",
  "decline",
  "goal_seeking",
  "s_shaped",
  "oscillation",
  "overshoot_and_collapse",
  "overshoot_and_oscillation",
  "unclassified"
] as const;
export type BehaviourMode = (typeof BEHAVIOUR_MODES)[number];

export const MODE_LABEL: Record<BehaviourMode, string> = {
  equilibrium: "Equilibrium",
  linear_growth: "Linear growth",
  linear_decline: "Linear decline",
  growth: "Accelerating growth",
  decline: "Accelerating decline",
  goal_seeking: "Goal seeking",
  s_shaped: "S-shaped growth",
  oscillation: "Oscillation",
  overshoot_and_collapse: "Overshoot and collapse",
  overshoot_and_oscillation: "Overshoot and oscillation",
  unclassified: "Unclassified"
};

/** The glossary term each mode is. */
export const MODE_TERM: Record<BehaviourMode, string> = {
  equilibrium: "equilibrium",
  linear_growth: "behaviour-mode",
  linear_decline: "behaviour-mode",
  growth: "exponential-growth",
  decline: "behaviour-mode",
  goal_seeking: "goal-seeking",
  s_shaped: "s-shaped-growth",
  oscillation: "oscillation",
  overshoot_and_collapse: "overshoot-and-collapse",
  overshoot_and_oscillation: "overshoot-and-oscillation",
  unclassified: "behaviour-mode"
};

/** Indices where the series turns, ignoring wiggles below `tolerance` of its range. */
export function turningPoints(values: number[], tolerance = 0.02): Array<{ index: number; kind: "peak" | "trough" }> {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const band = (max - min) * tolerance;
  const out: Array<{ index: number; kind: "peak" | "trough" }> = [];
  let direction = 0;
  let extreme = 0;
  for (let i = 1; i < values.length; i++) {
    const v = values[i];
    if (direction >= 0 && v > values[extreme]) extreme = i;
    if (direction <= 0 && v < values[extreme]) extreme = i;
    if (direction === 0) {
      if (Math.abs(v - values[0]) > band) direction = v > values[0] ? 1 : -1;
      continue;
    }
    if (direction > 0 && values[extreme] - v > band) {
      out.push({ index: extreme, kind: "peak" });
      direction = -1;
      extreme = i;
    } else if (direction < 0 && v - values[extreme] > band) {
      out.push({ index: extreme, kind: "trough" });
      direction = 1;
      extreme = i;
    }
  }
  return out;
}

export function classifyBehaviour(values: number[]): BehaviourMode {
  const xs = values.filter((v) => Number.isFinite(v));
  if (xs.length < 5 || xs.length !== values.length) return "unclassified";
  const min = Math.min(...xs);
  const max = Math.max(...xs);
  const range = max - min;
  const scale = Math.max(Math.abs(max), Math.abs(min), 1e-9);
  if (range <= scale * 1e-6) return "equilibrium";

  const turns = turningPoints(xs);
  if (turns.length >= 2) {
    // The first swing against the size of the later ones: a big first rise then smaller cycles is overshoot.
    const first = Math.abs(xs[turns[0].index] - xs[0]);
    const later = Math.abs(xs[turns[1].index] - xs[turns[0].index]);
    const end = xs[xs.length - 1];
    const settledAway = Math.abs(end - xs[0]) > range * 0.25;
    return settledAway && first > later * 1.2 ? "overshoot_and_oscillation" : "oscillation";
  }
  if (turns.length === 1) {
    const t = turns[0];
    const peak = xs[t.index];
    const rise = Math.abs(peak - xs[0]);
    const fall = Math.abs(peak - xs[xs.length - 1]);
    if (t.kind === "peak" && fall >= rise * 0.3) return "overshoot_and_collapse";
    return "unclassified";
  }

  // Monotonic: read how the size of the change evolves.
  const d = xs.slice(1).map((v, i) => Math.abs(v - xs[i]));
  const peakAt = d.indexOf(Math.max(...d));
  const position = peakAt / Math.max(1, d.length - 1);
  const rising = xs[xs.length - 1] > xs[0];
  // Equal increments also put the last increment near the maximum.
  // Check the whole path against the secant before testing acceleration.
  const slope = (xs[xs.length - 1] - xs[0]) / (xs.length - 1);
  if (xs.every((x, i) => Math.abs(x - (xs[0] + i * slope)) <= 1e-7 * range + 1e-12 * scale))
    return rising ? "linear_growth" : "linear_decline";
  const tail = d[d.length - 1];
  const head = d[0];
  const top = d[peakAt];
  if (position >= 0.9 || tail >= top * 0.9) return rising ? "growth" : "decline";
  if (position <= 0.1 || head >= top * 0.9) return "goal_seeking";
  if (tail <= top * 0.5 && head <= top * 0.5) return "s_shaped";
  return "unclassified";
}
