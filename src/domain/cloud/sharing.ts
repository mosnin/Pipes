import { z } from "zod";
import { AccessDenied, assertCan, can } from "@/domain/permissions";
import { OBJECT_URN_PATTERN, objectUrn } from "@/lib/admetos/events-contract";
import { drainSoon } from "@/lib/admetos/events";
import { matchesAuthority } from "@/lib/convex/authority";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { absent, authorize, conflict, read, record, type Version } from "./catalog";
import { checkRelated } from "./connected";
import { cardCount, delivery, DIRECTORY, projectReference, taskCards, taskReference, type Directory } from "./directory";
import { PROJECT_KIND, PROJECT_SUMMARY, RELEASE_KIND } from "./kinds";
import { parse } from "./plan";
import { projectInfo } from "./records";
import type { Project } from "./runtime";
import { transitions } from "./transaction";

const change = z.strictObject({ retryRemoval: z.literal(true).optional(), related: z.string().max(256).regex(OBJECT_URN_PATTERN).optional(), enabled: z.boolean(), revision: z.number().int().min(-1), projectRevision: z.number().int().min(0) });
export const projectId = z.string().regex(/^prj_[0-9a-f]{32}$/);

/** Separate from service metrics. Only a signed-in administrator may create or withdraw a grant. */
export async function directory(repos: RepositorySet, ctx: AppContext, id: string, update?: unknown, now = Date.now()) {
  // A task can finish while an administrator is withdrawing. Refresh and re-check the
  // original policy revision and authority on every conflict. Never rebase a new grant.
  for (let attempt = 0; attempt < 4; attempt++) {
    const result = await applyDirectory(repos, ctx, id, update, now);
    if (result) return result;
  }
  throw conflict("The project is busy. Refresh and retry the withdrawal.");
}

async function applyDirectory(repos: RepositorySet, ctx: AppContext, id: string, update: unknown, now: number) {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  const human = ctx.actorType === "user" && ctx.userId === ctx.actorId && !ctx.systemScope;
  if (update !== undefined) {
    if (!human) throw new AccessDenied("rails.manage");
    assertCan(ctx, "rails.manage");
  }
  const { workspaceId } = ctx;
  const project = await read<Project>(repos, ctx, PROJECT_KIND, id);
  if (project.id !== id || project.trial) throw absent();
  const [{ plan }, stored, ready] = await Promise.all([
    read<Version>(repos, ctx, RELEASE_KIND, project.version),
    repos.documents.get<Directory>(DIRECTORY, id),
    repos.documents.eventsReady?.()
  ]);
  if (stored && stored.workspaceId !== workspaceId) throw absent();
  const prior = stored?.data;
  if (!!prior !== !!project.sharing || (prior && (prior.generation !== project.sharing?.generation || prior.enabled !== project.sharing.enabled))) {
    throw conflict("The project changed. Refresh the graph status.");
  }
  const revision = prior?.rev ?? -1;
  const manage = human && can(ctx.role, "rails.manage");
  const grant = manage ? await repos.memberships.authority(workspaceId, "Admin", ctx.userId) : null;
  const linked = Boolean(grant?.organization);
  const live = prior?.enabled ? await repos.memberships.authority(workspaceId, "Admin", prior.grant.userId) : null;
  if (update === undefined) {
    if (prior && ready) void drainSoon();
    const enabled = !!prior?.enabled;
    const valid = !!(prior && matchesAuthority(live, prior.grant));
    return {
      id, revision, projectRevision: project.rev, enabled, manage, available: !!ready && linked,
      paused: enabled && (!valid || !ready), changedAt: prior?.at, project: objectUrn("project", id),
      taskCards: cardCount(plan), counts: delivery(project, plan, prior),
      slots: enabled && valid ? plan.tasks.map((_, i) => taskReference(id, prior!.generation, i + 1)) : []
    };
  }
  const request = parse(change, update);
  if (!grant || !linked) throw new AccessDenied("rails.manage");
  if (request.enabled && !ready) throw conflict("Connect Admetos Events on the workspace data service.");
  if (prior && prior.grant.organization !== grant.organization) throw conflict("This project belongs to a different organization.");
  const retry = request.retryRemoval && !request.enabled && prior && !prior.enabled && delivery(project, plan, prior).failed > 0;
  if (revision !== request.revision || (request.enabled && project.rev !== request.projectRevision) ||
    (!!prior?.enabled === request.enabled && !retry) || (request.retryRemoval && !retry)) {
    throw conflict("The project or its sharing policy changed. Refresh and review the latest status.");
  }
  if (request.enabled && prior && !prior.enabled) {
    const previous = delivery(project, plan, prior);
    if (previous.sent !== previous.total) throw conflict("Check outstanding removal receipts before sharing again.");
  }

  // Use a separate policy revision. Preserve terminal timestamps, cost, queue offers and worker leases.
  const at = Math.max(now, (project.sharing?.at ?? 0) + 1);
  const enabled = request.enabled;
  if (request.related && !enabled) throw conflict("Withdrawal cannot add a related record.");
  if (request.related) await checkRelated(workspaceId, grant.organization, request.related);
  const related = enabled ? !!request.related : !!prior?.related;
  const generation = (prior?.generation ?? 0) + Number(enabled);
  const data: Directory = { enabled, related, rev: revision + 1, at, generation, grant, receipts: {} };
  const next = { ...project, rev: project.rev + 1, sharing: { at, generation, enabled } };
  const action = enabled ? "graph_shared" : retry ? "graph_removal_retried" : "graph_withdrawn";
  const journal = transitions(ctx, next, [{ type: action }]);
  journal.data.at = at;
  const base = { workspaceId, id, refId: project.version };
  const saved = await repos.documents.commit({
    put: { ...base, kind: DIRECTORY, expectedRev: revision, data },
    guard: { kind: PROJECT_KIND, id, expectedRev: project.rev, authority: grant },
    inserts: [{ ...base, kind: PROJECT_KIND, data: next },
      { ...base, kind: PROJECT_SUMMARY, data: projectInfo(next, plan, now) }, journal],
    events: [...taskCards(next, plan), ...(related ? [projectReference(next, request.related)] : [])]
  });
  if (!saved.ok && !enabled) return null;
  if (!saved.ok) throw conflict("The project, grant or organization changed. Review it again.");
  await record(repos, ctx, "project", id, "project." + action);
  return { id, revision: data.rev, projectRevision: next.rev, enabled };
}

export type DirectoryStatus = Extract<Awaited<ReturnType<typeof directory>>, { counts: unknown }>;
