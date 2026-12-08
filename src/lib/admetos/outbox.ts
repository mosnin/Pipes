/**
 * The Admetos event outbox. A change Pipes publishes (a system created or archived) is written to
 * the outbox in the same transaction as the change itself, so it is published if and only if the
 * change commits: a crash between the write and the publish leaves a pending row, and the next
 * drain sends it. Publishing reads only the row, never the record, so the event says what was true
 * when it was written.
 *
 * Drains claim due rows conditionally (a claim id plus a lease), so two drains running at once
 * never send the same row twice in one lease, and a drain whose lease lapsed cannot settle a row
 * another drain has since claimed. Each row keeps its CloudEvents id and traceparent for life:
 * every resend is the same event to the bus (which is idempotent on the id) and continues the same
 * trace. A failed attempt backs off exponentially; after OUTBOX_MAX_ATTEMPTS, or on a permanent
 * refusal, the row is kept as a dead letter, which an operator lists (`deadLetterOf`) and puts back
 * (`redriveRow`) with the same id, so the bus dedupes it if an earlier attempt did land. Sent rows are
 * pruned after seven days. These are the platform's delivery rules (Admetos ADR 0060),
 * held to the vendored conformance kit by tests/unit/admetos-delivery.test.ts.
 *
 * Pure apart from the injected store and fetch, and free of Next.js and path aliases, so the
 * Convex deployment (convex/admetosOutbox.ts) and the mock store run the same code.
 */
import { buildEnvelope, cardTitle, type AdmetosChange, type AdmetosEnvelope, type RecordChange } from "./events-contract";
import { publishToBus, type AdmetosBusConfig, type PublishDeps, type PublishOutcome } from "./bus";
import { traceIdOf, traceparentFor } from "./trace";

export type OutboxStatus = "pending" | "sent" | "dead";

export type OutboxRow = {
  /** The CloudEvents id: the idempotency key on the bus, fixed when the row is written. */
  eventId: string;
  orgId: string;
  workspaceId: string;
  envelope: AdmetosEnvelope;
  /** The trace every attempt at this event continues (W3C traceparent). */
  traceparent: string;
  status: OutboxStatus;
  attempts: number;
  /** When a pending row is next due; while claimed, when its lease ends. */
  nextAttemptAt: number;
  claimId?: string;
  lastError?: string;
  createdAt: number;
  sentAt?: number;
  /** When the row became a dead letter. */
  deadAt?: number;
  /** When an operator last put the row back. */
  redrivenAt?: number;
};

/** A dead letter, as every Admetos product lists one (`DeadLetter` in @admetos/contracts). Never the event's data. */
export type DeadLetter = {
  eventId: string;
  type: string;
  subject?: string;
  orgid: string;
  attempts: number;
  error: string;
  failedAt: number;
  redrivenAt?: number;
};

export type ClaimedRow = OutboxRow & { claimId: string };

export type Settlement =
  | { status: "sent"; attempts: number; at: number }
  | { status: "pending"; attempts: number; nextAttemptAt: number; error: string }
  | { status: "dead"; attempts: number; error: string; at: number };

/**
 * How long a claimed row is held before another drain may take it: longer than a whole batch can
 * take (each attempt is at most two calls of ten seconds), and than a Convex action may run.
 */
export const OUTBOX_LEASE_MS = 11 * 60_000;
/** Attempts before a row that keeps failing becomes a dead letter. */
export const OUTBOX_MAX_ATTEMPTS = 8;
export const OUTBOX_BASE_DELAY_MS = 30_000;
export const OUTBOX_MAX_DELAY_MS = 60 * 60_000;
/** Sent rows are kept this long, then pruned. Dead letters are kept. */
export const OUTBOX_SENT_RETENTION_MS = 7 * 24 * 60 * 60_000;
export const OUTBOX_BATCH = 25;

/** Delay before the next attempt after `attempts` failed ones: 30s, 1m, 2m, ... capped at an hour. */
export function retryDelay(attempts: number): number {
  return Math.min(OUTBOX_BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1), OUTBOX_MAX_DELAY_MS);
}

/**
 * The row recording one system change for an org. Its event id is deterministic in the change
 * (src/lib/admetos/events-contract.ts envelopeId), so writing the same change twice is one event.
 */
export async function systemOutboxRow(input: {
  change: AdmetosChange;
  system: { id: string; workspaceId: string; name: string };
  orgId: string;
  at: number;
  version?: string | number;
  /** The trace of the request that made the change, when there is one. */
  traceparent?: string;
}): Promise<OutboxRow> {
  return recordOutboxRow({
    record: { change: input.change, kind: "system", id: input.system.id, card: { is: "document", title: cardTitle(input.system.name, "System") }, at: input.at, version: input.version },
    orgId: input.orgId,
    workspaceId: input.system.workspaceId,
    traceparent: input.traceparent
  });
}

/** The outbox row for any record change Pipes publishes (`ADMETOS_PUBLISHES`). */
export async function recordOutboxRow(input: { record: RecordChange; orgId: string; workspaceId: string; traceparent?: string }): Promise<OutboxRow> {
  const envelope = await buildEnvelope(input.record, input.orgId, input.workspaceId);
  return {
    eventId: envelope.id,
    orgId: input.orgId,
    workspaceId: input.workspaceId,
    envelope,
    traceparent: input.traceparent ?? (await traceparentFor(envelope.id)),
    status: "pending",
    attempts: 0,
    nextAttemptAt: input.record.at,
    createdAt: input.record.at
  };
}

// ── Rules every store applies ───────────────────────────────────────────────

/** Due rows, oldest due first, each given `claimId` and a lease. Mutates the rows it returns. */
export function claimDueRows(rows: OutboxRow[], now: number, limit: number, claimId: string): ClaimedRow[] {
  const due = rows.filter((r) => r.status === "pending" && r.nextAttemptAt <= now).sort((a, b) => a.nextAttemptAt - b.nextAttemptAt).slice(0, limit);
  for (const row of due) {
    row.claimId = claimId;
    row.nextAttemptAt = now + OUTBOX_LEASE_MS;
  }
  return due as ClaimedRow[];
}

/** Applies a settlement to the row only while `claimId` still holds it. Mutates `row`. */
export function settleRow(row: OutboxRow, claimId: string, settlement: Settlement): boolean {
  if (row.status !== "pending" || row.claimId !== claimId) return false;
  row.attempts = settlement.attempts;
  delete row.claimId;
  if (settlement.status === "sent") {
    row.status = "sent";
    row.sentAt = settlement.at;
    delete row.lastError;
  } else if (settlement.status === "pending") {
    row.nextAttemptAt = settlement.nextAttemptAt;
    row.lastError = settlement.error;
  } else {
    row.status = "dead";
    row.lastError = settlement.error;
    row.deadAt = settlement.at;
  }
  return true;
}

/** A dead letter's listing. */
export function deadLetterOf(row: OutboxRow): DeadLetter {
  return {
    eventId: row.eventId,
    type: row.envelope.type,
    ...(row.envelope.subject ? { subject: row.envelope.subject } : {}),
    orgid: row.orgId,
    attempts: Math.max(1, row.attempts),
    error: row.lastError ?? "dead",
    failedAt: row.deadAt ?? row.nextAttemptAt,
    ...(row.redrivenAt !== undefined ? { redrivenAt: row.redrivenAt } : {})
  };
}

/** Puts a dead letter back: pending, due now, a fresh set of attempts, the same event. Mutates `row`; false for anything else. */
export function redriveRow(row: OutboxRow, now: number): boolean {
  if (row.status !== "dead") return false;
  row.status = "pending";
  row.attempts = 0;
  row.nextAttemptAt = now;
  row.redrivenAt = now;
  delete row.claimId;
  delete row.deadAt;
  return true;
}

export function isPrunable(row: OutboxRow, now: number): boolean {
  return row.status === "sent" && row.sentAt !== undefined && row.sentAt < now - OUTBOX_SENT_RETENTION_MS;
}

/** What one attempt's outcome means for its row. */
export function settlementFor(row: OutboxRow, outcome: PublishOutcome, now: number): Settlement {
  const attempts = row.attempts + 1;
  if (outcome.kind === "published") return { status: "sent", attempts, at: now };
  if (outcome.kind === "dropped") return { status: "dead", attempts, error: outcome.reason.slice(0, 500), at: now };
  if (attempts >= OUTBOX_MAX_ATTEMPTS) return { status: "dead", attempts, error: outcome.reason.slice(0, 500), at: now };
  return { status: "pending", attempts, nextAttemptAt: now + retryDelay(attempts), error: outcome.reason };
}

// ── Draining ────────────────────────────────────────────────────────────────

/** Where the outbox lives. `claim` and `settle` must each be atomic. */
export interface OutboxStore {
  claim(now: number, limit: number): Promise<ClaimedRow[]>;
  /** False when the row is no longer held by `claimId` (its lease lapsed and another drain took it). */
  settle(eventId: string, claimId: string, settlement: Settlement): Promise<boolean>;
  prune(now: number): Promise<number>;
  /** The newest dead letters. */
  deadLetters(limit?: number): Promise<DeadLetter[]>;
  /** Puts one dead letter back; false when `eventId` names no dead letter. */
  redrive(eventId: string, now: number): Promise<boolean>;
}

export type DrainResult = { claimed: number; sent: number; retrying: number; dead: number };

/** One pass: claim what is due, attempt each once, record each outcome. */
export async function drainOutbox(store: OutboxStore, cfg: AdmetosBusConfig, deps: PublishDeps, limit = OUTBOX_BATCH): Promise<DrainResult> {
  const rows = await store.claim(deps.now(), limit);
  const result: DrainResult = { claimed: rows.length, sent: 0, retrying: 0, dead: 0 };
  for (const row of rows) {
    let outcome: PublishOutcome;
    try {
      outcome = await publishToBus(row.envelope, cfg, deps, row.traceparent);
    } catch (error) {
      outcome = { kind: "retry", reason: error instanceof Error ? error.message : "error" };
    }
    const settlement = settlementFor(row, outcome, deps.now());
    if (!(await store.settle(row.eventId, row.claimId, settlement))) continue;
    if (settlement.status === "sent") result.sent += 1;
    else if (settlement.status === "pending") result.retrying += 1;
    else {
      result.dead += 1;
      console.warn(`[admetos] event dead-lettered ${row.envelope.type} ${row.eventId} after ${settlement.attempts} attempts: ${settlement.error} trace=${traceIdOf(row.traceparent)}`);
    }
  }
  return result;
}

/**
 * An OutboxStore over a list of rows that `read` loads and `write` saves whole. Each operation is
 * one synchronous read, change and write, which is atomic for a single-process file or memory
 * store (the mock store and tests). Convex has its own store, in convex/admetosOutbox.ts.
 */
export function rowsOutboxStore(read: () => OutboxRow[], write: (rows: OutboxRow[]) => void, newClaimId: () => string = () => crypto.randomUUID()): OutboxStore {
  return {
    async claim(now, limit) {
      const rows = read();
      const claimed = claimDueRows(rows, now, limit, newClaimId());
      if (claimed.length) write(rows);
      return claimed.map((r) => structuredClone(r));
    },
    async settle(eventId, claimId, settlement) {
      const rows = read();
      const row = rows.find((r) => r.eventId === eventId);
      if (!row || !settleRow(row, claimId, settlement)) return false;
      write(rows);
      return true;
    },
    async prune(now) {
      const rows = read();
      const kept = rows.filter((r) => !isPrunable(r, now));
      if (kept.length !== rows.length) write(kept);
      return rows.length - kept.length;
    },
    async deadLetters(limit = 100) {
      return newestDeadLetters(read(), limit);
    },
    async redrive(eventId, now) {
      const rows = read();
      const row = rows.find((r) => r.eventId === eventId);
      if (!row || !redriveRow(row, now)) return false;
      write(rows);
      return true;
    }
  };
}

/** The newest dead letters among `rows`, at most `limit`. */
export function newestDeadLetters(rows: readonly OutboxRow[], limit = 100): DeadLetter[] {
  return rows
    .filter((r) => r.status === "dead")
    .map(deadLetterOf)
    .sort((a, b) => b.failedAt - a.failedAt)
    .slice(0, Math.max(1, Math.min(500, Math.floor(limit))));
}
