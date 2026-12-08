/**
 * The one rule for whether a billing event changes a workspace's plan, shared by the mock store
 * and the Convex mutation (convex/app.ts applyBillingEvent) so the two cannot disagree. Pure: the
 * caller has already checked the event id is new and the workspace exists, and writes the result.
 */
export type CurrentPlanState = { lastEventAt?: number; externalSubscriptionId?: string } | null | undefined;

export function billingEventOutcome(
  current: CurrentPlanState,
  input: { occurredAt: number; externalSubscriptionId?: string; ifCurrentSubscription?: boolean }
): "applied" | "stale" | "superseded" {
  if (current?.lastEventAt !== undefined && input.occurredAt < current.lastEventAt) return "stale";
  const held = current?.externalSubscriptionId;
  if (input.ifCurrentSubscription && held && input.externalSubscriptionId && held !== input.externalSubscriptionId) return "superseded";
  return "applied";
}
