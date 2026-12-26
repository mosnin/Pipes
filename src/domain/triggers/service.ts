import crypto from "node:crypto";
import { encryptSecret, decryptSecret } from "@/domain/connections/service";
import { RunError } from "@/domain/runs/engine";
import { deliverSigned, isSafeOutboundUrl } from "./delivery";
import { requireAuthority } from "./authority";
import { matchesAuthority, type Authority, type DocumentGuard } from "@/lib/convex/authority";
import { describeCronError, nextFireBetween } from "@/domain/triggers/cron";
import type { WorkflowRun } from "@/domain/runs/types";
import type { RepositorySet } from "@/lib/repositories/contracts";

export const TRIGGERS_KIND = "system_triggers";

export type ScheduleEntry = { enabledAt?: string; sponsor?: Authority; id: string; cron: string; enabled: boolean; label?: string; input?: unknown; lastFiredAt?: string; createdAt: string };

export type SystemTriggers = {
  systemId: string;
  rev?: number;
  webhookSponsor?: Authority;
  outboundSponsor?: Authority;
  outboundCiphertext?: string;
  /** Inbound: POST /api/hooks/{systemId} with this key starts a run. Stored as a hash; shown once. */
  webhookKeyHash?: string;
  webhookKeyPreview?: string;
  webhookEnabled: boolean;
  schedules: ScheduleEntry[];
  /** Outbound: Pipes POSTs run events here, signed with HMAC-SHA256. */
  outboundUrl?: string;
  outboundSecret?: string;
  outboundEvents: string[];
};

export const OUTBOUND_EVENTS = ["run.started", "run.completed", "run.failed", "run.canceled", "approval.requested"] as const;

const hashKey = (key: string) => crypto.createHash("sha256").update(key).digest("hex");

export function signPayload(secret: string, body: string, timestamp: string): string {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export type DueSchedule = {
  workspaceId: string; systemId: string; schedule: ScheduleEntry; fireAt: string; checkedAt: string; rev: number
};

function sameKey(t: SystemTriggers, key: string | null) {
  if (!key || !t.webhookEnabled || !t.webhookKeyHash) return false;
  const a = Buffer.from(hashKey(key));
  const b = Buffer.from(t.webhookKeyHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createTriggerService(repos: RepositorySet) {
  async function read(systemId: string): Promise<SystemTriggers> {
    const doc = await repos.documents.get<SystemTriggers>(TRIGGERS_KIND, systemId);
    return doc ? { ...doc.data, rev: doc.data.rev ?? 0 } :
      { systemId, rev: -1, webhookEnabled: false, schedules: [], outboundEvents: [...OUTBOUND_EVENTS] };
  }

  async function write(workspaceId: string, source: SystemTriggers) {
    const expectedRev = source.rev ?? 0;
    const { outboundSecret, ...fields } = source;
    const data = { ...fields, rev: expectedRev + 1,
      ...(outboundSecret && !fields.outboundCiphertext ? { outboundCiphertext: encryptSecret(outboundSecret) } : {}) };
    const result = await repos.documents.commit({
      put: { kind: TRIGGERS_KIND, id: source.systemId, workspaceId, refId: source.systemId, data, expectedRev }
    });
    if (!result.ok) throw new RunError("conflict", "Another person or timer changed the triggers. Refresh and retry.");
    return data;
  }
  const approved = (workspaceId: string, userId?: string) => requireAuthority(repos, workspaceId, "Editor", userId);
  async function guard(workspaceId: string, id: string, expectedRev: number, sponsor?: Authority): Promise<DocumentGuard> {
    const authority = await requireAuthority(repos, workspaceId, "Editor", undefined, sponsor);
    return { kind: TRIGGERS_KIND, id, expectedRev, authority };
  }

  return {
    read,

    /** Public view omits all key material and private membership identifiers. */
    async view(systemId: string) {
      const doc = await repos.documents.get<SystemTriggers>(TRIGGERS_KIND, systemId);
      const t = doc?.data ?? await read(systemId);
      const access = new Map<string, Promise<boolean>>();
      const blocked = (sponsor?: Authority) => {
        if (!doc) return false;
        const key = JSON.stringify(sponsor) ?? "legacy";
        if (!access.has(key)) access.set(key, requireAuthority(repos, doc.workspaceId, "Editor", undefined, sponsor)
          .then(() => false).catch(() => true));
        return access.get(key)!;
      };
      return {
        webhookEnabled: t.webhookEnabled, webhookKeyPreview: t.webhookKeyPreview,
        webhookBlocked: !!t.webhookKeyHash && await blocked(t.webhookSponsor),
        schedules: await Promise.all(t.schedules.map(async ({ sponsor, ...schedule }) => ({
          ...schedule, blocked: schedule.enabled && await blocked(sponsor)
        }))),
        outboundUrl: t.outboundUrl, outboundConfigured: Boolean(t.outboundUrl && (t.outboundSecret || t.outboundCiphertext)),
        outboundBlocked: !!t.outboundUrl && await blocked(t.outboundSponsor), outboundEvents: t.outboundEvents
      };
    },

    async rotateWebhookKey(workspaceId: string, systemId: string, userId?: string): Promise<string> {
      const t = await read(systemId);
      const key = `pwh_${crypto.randomBytes(24).toString("base64url")}`;
      await write(workspaceId, { ...t, webhookEnabled: true, webhookSponsor: await approved(workspaceId, userId),
        webhookKeyHash: hashKey(key), webhookKeyPreview: `${key.slice(0, 8)}…${key.slice(-4)}` });
      return key;
    },

    async setWebhookEnabled(workspaceId: string, systemId: string, enabled: boolean, userId?: string) {
      const t = await read(systemId);
      if (enabled && t.webhookKeyHash) {
        // Rotating is required if access has lapsed. Never reauthorize an old key silently.
        await guard(workspaceId, systemId, t.rev ?? 0, t.webhookSponsor);
        t.webhookSponsor = await approved(workspaceId, userId);
      }
      return write(workspaceId, { ...t, webhookEnabled: enabled && Boolean(t.webhookKeyHash) });
    },

    async webhookGuard(systemId: string, key: string | null): Promise<DocumentGuard | null> {
      const doc = await repos.documents.get<SystemTriggers>(TRIGGERS_KIND, systemId);
      if (!doc || !sameKey(doc.data, key)) return null;
      return guard(doc.workspaceId, systemId, doc.data.rev ?? 0, doc.data.webhookSponsor).catch(() => null);
    },

    async verifyWebhookKey(systemId: string, key: string | null) {
      return !!await this.webhookGuard(systemId, key);
    },

    async addSchedule(workspaceId: string, systemId: string, input: { cron: string; label?: string; input?: unknown }, userId?: string) {
      const error = describeCronError(input.cron);
      if (error) throw new RunError("bad_request", error);
      const t = await read(systemId);
      if (t.schedules.length >= 10) throw new RunError("bad_request", "A workflow can have at most 10 schedules.");
      const entry: ScheduleEntry = { id: "sch_" + crypto.randomUUID(), cron: input.cron.trim(), label: input.label?.trim() || undefined,
        sponsor: await approved(workspaceId, userId), input: input.input, enabled: true, createdAt: new Date().toISOString() };
      await write(workspaceId, { ...t, schedules: [...t.schedules, entry] });
      return entry;
    },

    async updateSchedule(workspaceId: string, systemId: string, scheduleId: string, patch: { enabled?: boolean }, userId?: string) {
      const t = await read(systemId);
      const sponsor = patch.enabled ? await approved(workspaceId, userId) : undefined;
      return write(workspaceId, { ...t, schedules: t.schedules.map((s) => (s.id === scheduleId ? {
        ...s, ...patch, ...(sponsor ? { sponsor, enabledAt: new Date().toISOString() } : {})
      } : s)) });
    },

    async removeSchedule(workspaceId: string, systemId: string, scheduleId: string) {
      const t = await read(systemId);
      return write(workspaceId, { ...t, schedules: t.schedules.filter((s) => s.id !== scheduleId) });
    },

    async setOutbound(workspaceId: string, systemId: string, input: { url?: string; events?: string[] }, userId?: string): Promise<{ secret?: string }> {
      const t = await read(systemId);
      if (!input.url) {
        await write(workspaceId, { ...t, outboundUrl: undefined, outboundSponsor: undefined, outboundSecret: undefined, outboundCiphertext: undefined });
        return {};
      }
      if (!isSafeOutboundUrl(input.url)) throw new RunError("bad_request", "Use a public HTTPS URL for outbound events.");
      const sponsor = await approved(workspaceId, userId);
      const reuse = t.outboundUrl === input.url && t.outboundSponsor && matchesAuthority(sponsor, t.outboundSponsor) && t.outboundCiphertext;
      const secret = reuse ? undefined : "pws_" + crypto.randomBytes(24).toString("base64url");
      const events = (input.events ?? t.outboundEvents).filter((e) => (OUTBOUND_EVENTS as readonly string[]).includes(e));
      await write(workspaceId, { ...t, outboundUrl: input.url, outboundSponsor: sponsor, outboundSecret: undefined,
        outboundCiphertext: secret ? encryptSecret(secret) : t.outboundCiphertext, outboundEvents: events });
      return { secret };
    },

    /** Deliver a run event to the system's outbound URL, if one is configured. Best effort, 5s timeout. */
    async deliver(event: string, run: WorkflowRun): Promise<void> {
      const t = await read(run.systemId);
      if (!t.outboundUrl || !t.outboundEvents.includes(event) || !isSafeOutboundUrl(t.outboundUrl)) return;
      const grant = await requireAuthority(repos, run.workspaceId, "Editor", undefined, t.outboundSponsor).catch(() => null);
      if (!grant) return;
      const secret = t.outboundCiphertext ? decryptSecret(t.outboundCiphertext) : t.outboundSecret;
      if (!secret) return;
      const body = JSON.stringify({
        event,
        runId: run.id,
        systemId: run.systemId,
        systemName: run.systemName,
        status: run.status,
        currentNodeId: run.currentNodeId,
        currentStepTitle: run.currentNodeId ? run.snapshot.nodes.find((n) => n.id === run.currentNodeId)?.title : undefined,
        at: new Date().toISOString()
      });
      const timestamp = String(Math.floor(Date.now() / 1000));
      await deliverSigned(t.outboundUrl, {
        "content-type": "application/json", "x-pipes-event": event, "x-pipes-timestamp": timestamp,
        "x-pipes-signature": "sha256=" + signPayload(secret, body, timestamp)
      }, body).catch(() => undefined);
    },

    /** Read only. The delivery cursor advances after a durable run receipt. */
    async collectDue(now = new Date()) {
      const docs = await repos.documents.list<SystemTriggers>(TRIGGERS_KIND, { allWorkspaces: true });
      const due: DueSchedule[] = [];
      for (const { workspaceId, data } of docs) {
        for (const schedule of data.schedules) {
          if (!schedule.enabled) continue;
          const after = new Date(Math.max(Date.parse(schedule.lastFiredAt ?? schedule.createdAt),
            Date.parse(schedule.enabledAt ?? schedule.createdAt)));
          if (describeCronError(schedule.cron)) continue;
          const fire = nextFireBetween(schedule.cron, after, now);
          if (fire) due.push({ workspaceId, systemId: data.systemId, schedule, fireAt: fire.toISOString(),
            rev: data.rev ?? 0, checkedAt: now.toISOString() });
        }
      }
      return due;
    },

    async scheduleGuard(item: DueSchedule) {
      return guard(item.workspaceId, item.systemId, item.rev, item.schedule.sponsor);
    },

    async acknowledge(deliveries: DueSchedule[]) {
      const groups = new Map<string, DueSchedule[]>();
      for (const item of deliveries) {
        const group = groups.get(item.systemId) ?? [];
        group.push(item);
        groups.set(item.systemId, group);
      }
      for (const [systemId, group] of groups) {
        const t = await read(systemId);
        const first = group[0];
        // A concurrent edit invalidates this cursor. Replaying the same fire reads its receipt.
        if (first.rev !== t.rev) continue;
        const schedules = t.schedules.map((s) => {
          const receipt = group.find((i) => i.schedule.id === s.id);
          return receipt ? { ...s, lastFiredAt: receipt.checkedAt } : s;
        });
        try { await write(first.workspaceId, { ...t, schedules }); }
        catch (e) { if (!(e instanceof RunError && e.code === "conflict")) throw e; }
      }
    }
  };
}

export type TriggerService = ReturnType<typeof createTriggerService>;
