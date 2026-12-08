/**
 * Corrections (Admetos ADR 0056): a person marking a finished run wrong rejects the work of the
 * Admetos agent that walked it. Pipes publishes that as `claim.graded` with the verdict `refuted`,
 * so it reaches the agent's track record in Admetos.
 *
 * The claim is the one every run implicitly makes, that its outcome is kept. It is made when the
 * run ended and refuted when the person marked it; it counts only within 30 days of the run ending.
 * A run is marked once (`engine.markRunWrong`), so it is corrected once.
 *
 * Nothing typed leaves: the statement is fixed, and no output, note or reason is in the event.
 */

import { objectUrn, type RecordChange } from "@/lib/admetos/events-contract";
import { personGrader } from "@/lib/admetos/person-grader";
import type { Actor, WorkflowRun } from "./types";

/** Contract `CORRECTION_WINDOW_DAYS`. */
export const CORRECTION_WINDOW_DAYS = 30;
const DAY = 86_400_000;

const ADMETOS_AGENT = /^admetos:(agt_[A-Za-z0-9_]{8,64})$/;

/** The Admetos agent an actor is, by its `agt_` id, or null for a person, a Pipes token or Pipes itself. */
export function admetosAgentOf(actor: Actor | undefined): string | null {
  return actor?.type === "agent" ? (ADMETOS_AGENT.exec(actor.id)?.[1] ?? null) : null;
}

/** The Admetos agent whose work the run's outcome is: the last one to complete a step, else the one that started it. */
export function runAgent(run: WorkflowRun): string | null {
  for (let i = run.steps.length - 1; i >= 0; i--) {
    const step = run.steps[i]!;
    if (!step.completedAt) continue;
    const agent = admetosAgentOf(step.performedBy);
    if (agent) return agent;
  }
  return admetosAgentOf(run.startedBy);
}

/** Contract `correctionClaimId` for Pipes' one kind of correction: a person rejecting an agent's run. */
export function correctionClaimId(runId: string): string {
  return `correction.reject.run.${runId}`;
}

/**
 * The `claim.graded` a run marked wrong publishes, or null when it does not count: no Admetos agent
 * did the work, the run never ended, or it was marked after the window. `subject` is the Admetos
 * subject the person's account is linked to (`users.admetosSubject`), when it is.
 */
export function runCorrection(run: WorkflowRun, by: Actor, at: string, subject: string | null = null): RecordChange | null {
  const agent = runAgent(run);
  if (!agent || !run.endedAt || by.type !== "user") return null;
  const grader = personGrader(by.id, subject);
  if (!grader) return null;
  const workAt = Date.parse(run.endedAt);
  const markedAt = Date.parse(at);
  if (!Number.isFinite(workAt) || !Number.isFinite(markedAt) || markedAt < workAt || markedAt - workAt > CORRECTION_WINDOW_DAYS * DAY) return null;
  const claimId = correctionClaimId(run.id);
  const id = objectUrn("claim", claimId);
  const work = objectUrn("run", run.id);
  const statement = "The agent's decision is kept";
  const dueAt = new Date(workAt + CORRECTION_WINDOW_DAYS * DAY).toISOString();
  return {
    change: "claim.graded",
    kind: "claim",
    id: claimId,
    card: { is: "claim", title: statement, state: "graded", due: dueAt, outcome: "refuted" },
    links: [{ rel: "about", urn: work, is: "run" }],
    at: markedAt,
    version: claimId,
    data: {
      claim: {
        version: 1,
        id,
        subject: work,
        claimant: { kind: "agent", id: agent },
        delegation: [],
        statement,
        check: { kind: "attest", attester: { kind: "person", role: "reviewer" } },
        madeAt: new Date(workAt).toISOString(),
        dueAt
      },
      verdict: {
        version: 1,
        claim: id,
        outcome: "refuted",
        // Their Admetos subject when linked, else Pipes' own URN for them; never a name or an address.
        grader: { kind: "person", id: grader },
        observed: false,
        evidence: [],
        at: new Date(markedAt).toISOString()
      }
    }
  };
}
