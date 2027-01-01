import { reviseCutoff, type CutoffOrigin } from "./cutoff-study";
import { revisedHierarchy } from "./hierarchy";
import type { Version } from "./records";
import { thresholdPlan, type ThresholdOrigin } from "./threshold-study";
import { panelPlan, type VoteOrigin } from "./vote-study";

/** Both the local lab and the authenticated service apply only a change
 * derived from the registered test and its locked source version. */
export function decisionChange(source: Version, origin: CutoffOrigin | VoteOrigin | ThresholdOrigin) {
  if (origin.method === "review-cutoff.v1") {
    const { plan, hierarchy, cutoff } = reviseCutoff(source, origin);
    return { plan, provenance: { hierarchy, cutoff } };
  }
  const change = origin.method === "field-threshold.v1"
    ? { plan: thresholdPlan(source.plan, origin), rule: { threshold: origin } }
    : { plan: panelPlan(source.plan, origin), rule: { voting: origin } };
  return { plan: change.plan, provenance: { ...change.rule, hierarchy: revisedHierarchy(source, change.plan) } };
}
