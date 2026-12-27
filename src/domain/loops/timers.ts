import { matches, parseCron } from "@/domain/triggers/cron";
import { RUN_START_KEY_KIND } from "@/domain/runs/service";
import { triggerContext } from "@/lib/api/trigger-context";
import type { RepositorySet } from "@/lib/repositories/contracts";
import { LOOP_TIMER_KIND } from "./kinds";
import type { LoopService } from "./service";
import type { LoopTrigger } from "./types";

/** Convert to civil fields in the chosen zone. Dedup by wall minute across a fall-back.
 * A nonexistent local minute in spring has no matching UTC instant and is skipped. */
export function dueMinute(triggers: LoopTrigger[], activatedAt: string, now: Date) {
  const floor = Math.floor(now.getTime() / 60000) * 60000;
  const activated = Date.parse(activatedAt);
  if (!Number.isFinite(floor) || !Number.isFinite(activated)) return;
  const schedules = triggers.flatMap((t) => t.type === "manual" ? [] : [{
    schedule: parseCron(t.cron), zone: t.tz, clock: new Intl.DateTimeFormat("en-US", {
      timeZone: t.tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
    })
  }]);
  // Coalesce missed ticks into the most recent eligible minute. Never backfill before activation.
  for (let utc = floor; utc >= activated && utc > floor - 300000; utc -= 60000) {
    for (const { schedule, zone, clock } of schedules) {
      const parts = Object.fromEntries(clock.formatToParts(utc).map(({ type, value }) => [type, Number(value)]));
      const local = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute));
      if (matches(schedule, local)) return zone + ":" + local.toISOString().slice(0, 16);
    }
  }
}

type Tick = { version: string; activatedAt: string; activationId?: string };
type Dispatch = { loopId: string; runId?: string; error?: string };

/** Used by the existing authenticated schedules endpoint. No timers are armed by deployment. */
export async function dispatchLoops(repos: RepositorySet, loops: LoopService, now = new Date()) {
  const jobs = await repos.documents.list<Tick>(LOOP_TIMER_KIND, { allWorkspaces: true, refId: "enabled" });
  const results: Dispatch[] = [];
  let cursor = 0;
  async function next() {
    while (cursor < jobs.length) {
      const { workspaceId, id, data, refId } = jobs[cursor++];
      if (refId !== "enabled") continue;
      try {
        const ctx = await triggerContext(repos, workspaceId, "loop-scheduler:" + id);
        const version = await loops.version(ctx, id, data.version);
        const minute = dueMinute(version.content.triggers, data.activatedAt, now);
        if (!minute) continue;
        const idempotencyKey = "loop-timer:" + id + ":" + minute;
        if (await repos.documents.get(RUN_START_KEY_KIND, workspaceId + ":" + idempotencyKey)) continue;
        const run = await loops.startRun(ctx, id, { trigger: "schedule", expectedVersion: data.version,
          expectedActivation: data.activatedAt, expectedActivationId: data.activationId, idempotencyKey, actorLabel: "Loop schedule" });
        results.push({ loopId: id, runId: run.id });
      } catch (e) {
        const error = e && typeof e === "object" && "code" in e && typeof e.code === "string" ? e.code : "dispatch_failed";
        results.push({ loopId: id, error });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, () => next()));
  return results;
}
