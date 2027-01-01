import { RunError } from "@/domain/runs/engine";
import { matchesAuthority, type Authority } from "@/lib/convex/authority";
import type { RepositorySet } from "@/lib/repositories/contracts";

/** Resolve a sponsor now and carry that same membership into the guarded run transaction. */
export async function requireAuthority(repos: RepositorySet, workspace: string, level: Authority["level"],
  userId?: string, prior?: Authority) {
  const current = await repos.memberships.authority(workspace, level, userId ?? prior?.userId);
  if (!current || (prior && !matchesAuthority(current, prior))) {
    throw new RunError("not_allowed", "The person who enabled this trigger no longer has access. Ask an authorized person to enable it again.");
  }
  return current;
}
