/**
 * The Admetos shared-model shapes Pipes publishes, copied from the platform contract (Admetos
 * `packages/contracts/src/objects.ts`, `events.ts`) so Pipes does not depend on Admetos packages.
 * `tests/unit/admetos-events.test.ts` pins them to the contract when it is checked out beside this repo.
 */
import { ADMETOS_APP_ID } from "./config";

/** `EVENTS_AUDIENCE` in the contract: the bus's machine tokens. */
export const EVENTS_AUDIENCE = "urn:admetos:events";

export const UNIVERSAL_KINDS = ["person", "organization", "agent", "work", "document", "thread", "message", "meeting", "run", "file", "claim"] as const;
export type UniversalKind = (typeof UNIVERSAL_KINDS)[number];

export const LINK_RELATIONS = ["from", "about", "part_of", "blocks", "mentions", "result_of", "same_as"] as const;
export type LinkRelation = (typeof LINK_RELATIONS)[number];
export const MAX_LINKS = 20;

export const OBJECT_URN_PATTERN = /^urn:admetos:([a-z][a-z0-9-]*[a-z0-9]):([a-z][a-z0-9_]{0,39}):([A-Za-z0-9._~-]{1,128})$/;
export const EVENT_TYPE_PATTERN = /^com\.admetos\.[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

export type Link = { rel: LinkRelation; urn: string; is?: UniversalKind; title?: string };
export type ObjectCard =
  | { is: "document"; title: string; excerpt?: string }
  | { is: "work"; title: string; state: "open" | "active" | "done" | "canceled" }
  | { is: "run"; title: string; state: "queued" | "running" | "succeeded" | "failed" | "canceled" }
  | { is: "claim"; title: string; state: "graded"; due: string; outcome: "refuted" };

/**
 * Pipes' nouns in the shared model, and the one source of truth for the manifest's `objects`.
 * A system is the design; a workflow is the same record as agents walk it (the run tools take its
 * system id), so both open the system page. A run is one walk of a workflow. An approval step is a
 * run waiting on a person at one step: its id is `<runId>.<nodeId>` (`approvalStepId`), and
 * `/o/approval_step/{id}` opens the run. A loop version opens on its loop, which the object page
 * looks up. Every page checks workspace access itself.
 */
export const ADMETOS_OBJECTS = [
  { kind: "assembly", is: "document", path: "/studio?id={id}", description: "A saved system with all nested definitions and settings" },
  { kind: "sweep", is: "run", path: "/studio?sweep={id}", description: "Coordinated screening and verification of candidate designs" },
  { kind: "experiment", is: "run", path: "/studio?study={id}", description: "Reproducible simulation results for one system version" },
  { kind: "monitor", is: "document", path: "/monitor?tab=service&window={id}", description: "A closed five-minute interval of service measurements" },
  { kind: "blueprint", is: "document", path: "/systems?version={id}", description: "An immutable reusable system plan" },
  { kind: "project", is: "run", path: "/projects/{id}", description: "A project running a reviewed system version" },
  { kind: "task", is: "work", path: "/o/task/{id}", description: "A numbered task in a shared project graph" },
  { kind: "project_ref", is: "document", path: "/o/project_ref/{id}", description: "A project link to a shared record in another Admetos app" },
  { kind: "task_links", is: "document", path: "/o/task_links/{id}", description: "Additional prerequisites for a shared task" },
  { kind: "benchmark", is: "document", path: "/evaluations?benchmark={id}", description: "A registered answer test on fixed projects" },
  { kind: "evaluation", is: "run", path: "/evaluations?report={id}", description: "A bounded, simulated system evaluation" },
  { kind: "system", is: "document", path: "/systems/{id}", description: "A system: the workflow and loops agents follow" },
  { kind: "workflow", is: "document", path: "/systems/{id}", description: "A workflow agents walk, step by step" },
  { kind: "run", is: "run", path: "/runs/{id}", description: "One walk of a workflow, with its journal" },
  { kind: "approval_step", is: "work", path: "/o/approval_step/{id}", description: "A run step waiting on a person to decide" },
  { kind: "loop", is: "document", path: "/loops/{id}", description: "A standing objective and the workflow version that pursues it" },
  { kind: "loop_version", is: "document", path: "/o/loop_version/{id}", description: "One immutable version of a loop, named by its content hash" },
  { kind: "claim", is: "claim", path: "/o/claim/{id}", description: "A person marked an agent's run wrong" },
  { kind: "simulation", is: "run", path: "/o/simulation/{id}", description: "A replay of recorded runs through a candidate workflow version" }
] as const satisfies readonly { kind: string; is: UniversalKind; path: string; description: string }[];
export type ObjectKind = (typeof ADMETOS_OBJECTS)[number]["kind"];

/** The id of the approval a run waits on at one step. */
export function approvalStepId(runId: string, nodeId: string): string {
  return `${runId}.${nodeId}`;
}

/**
 * Where an object opens inside Pipes, or null for a kind Pipes does not declare. Never checks
 * access: the page it names does.
 */
export function locateObject(kind: string, id: string): string | null {
  if (!/^[A-Za-z0-9._~-]{1,128}$/.test(id)) return null;
  if (kind === "loop_version") return null; // needs a lookup: src/app/(app)/o/[kind]/[id]/page.tsx
  if (kind === "project_ref") {
    const m = /^(prj_[0-9a-f]{32})\.([1-9][0-9]{0,12})\.1$/.exec(id);
    return m ? "/projects/" + m[1] + "?sharing=1&grant=" + m[2] : null;
  }
  if (kind === "task" || kind === "task_links") {
    const m = /^(prj_[0-9a-f]{32})\.([1-9][0-9]{0,12})\.([1-9][0-9]{0,2})$/.exec(id);
    return m && Number(m[3]) <= 128 ? "/projects/" + m[1] + "?slot=" + m[3] + "&grant=" + m[2] : null;
  }
  if (kind === "claim") {
    const runId = /^correction\.reject\.run\.([A-Za-z0-9_~-]{1,100})$/.exec(id)?.[1];
    return runId ? `/runs/${runId}` : null;
  }
  if (kind === "simulation") {
    // A replay's id is `<systemId>.rpl_<hash>`; it opens on its workflow's observed map.
    const m = /^([A-Za-z0-9_~-]{1,100})\.(rpl_[0-9a-f]{24})$/.exec(id);
    return m ? `/systems/${m[1]}/observed?replay=${id}` : null;
  }
  if (kind === "approval_step") {
    const runId = id.split(".")[0];
    return runId ? `/runs/${runId}` : null;
  }
  const object = ADMETOS_OBJECTS.find((o) => o.kind === kind);
  return object ? object.path.replace("{id}", id) : null;
}

/** The events Pipes publishes. Anything not here never leaves the deployment. */
export const ADMETOS_PUBLISHES = [
  { type: "assembly.saved", description: "A workspace saved a system version" },
  { type: "sweep.changed", description: "A design search started, changed state or finished" },
  { type: "sweep.screened", description: "A design search accepted one group of measurements" },
  { type: "experiment.recorded", description: "A simulation study finished with reproducible evidence" },
  { type: "monitor.window_closed", description: "Consented service counts and response times for an active workspace" },
  { type: "blueprint.testing", description: "An operator authorized bounded tests of a read-only system" },
  { type: "blueprint.published", description: "An operator approved a reusable system version" },
  { type: "blueprint.retired", description: "An operator retired a reusable system version" },
  { type: "project.changed", description: "Project state, capacity and aggregate cost changed" },
  { type: "task.changed", description: "A shared task state or prerequisite changed" },
  { type: "task.deleted", description: "A project administrator withdrew a shared task reference" },
  { type: "benchmark.registered", description: "An answer test fixed its versions, case count and spending ceiling" },
  { type: "evaluation.recorded", description: "A simulation recorded a paired comparison on reserved cases" },
  { type: "run.changed", description: "Workflow run progress, duration and reported costs changed" },
  { type: "system.created", description: "A system was created" },
  { type: "system.archived", description: "A system was archived" },
  { type: "loop.created", description: "A loop was created, as a draft" },
  { type: "loop.version_published", description: "A loop has a new version (not yet active)" },
  { type: "loop.activated", description: "A person activated a loop version" },
  { type: "claim.graded", description: "A person marked an agent's run wrong" },
  { type: "simulation.result", description: "A workflow version was replayed against recorded runs" }
] as const;
export type AdmetosChange = (typeof ADMETOS_PUBLISHES)[number]["type"];

export function eventType(change: AdmetosChange): string {
  return `com.admetos.${ADMETOS_APP_ID}.${change}`;
}

export function objectUrn(kind: ObjectKind, id: string): string {
  const urn = `urn:admetos:${ADMETOS_APP_ID}:${kind}:${id}`;
  if (!OBJECT_URN_PATTERN.test(urn)) throw new Error(`cannot form an object urn from ${kind}/${id}`);
  return urn;
}

/** CloudEvents 1.0 + the Admetos extensions, field for field. */
export type AdmetosEnvelope = {
  specversion: "1.0";
  id: string;
  source: string;
  type: string;
  time: string;
  subject: string;
  datacontenttype: "application/json";
  data: { object?: ObjectCard; links?: Link[]; workspaceId: string } & Record<string, unknown>;
  orgid: string;
  actortype: "system";
  actorid: string;
};

const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A ULID-layout id deterministic in the change, so a retry is the same event to the bus. */
export async function envelopeId(time: number, key: string): Promise<string> {
  let ts = "";
  let t = Math.max(0, Math.floor(time));
  for (let i = 0; i < 10; i++) {
    ts = B32[t % 32] + ts;
    t = Math.floor(t / 32);
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ADMETOS_APP_ID}-object:${key}`)));
  let r = "";
  for (let i = 0; i < 16; i++) r += B32[digest[i]! % 32];
  return ts + r;
}

/** `data` holds a payload's own fields beside the card (a claim and its verdict); never typed text. */
export type RecordChange = { change: AdmetosChange; kind: ObjectKind; id: string; card: ObjectCard; links?: Link[]; at: number; version?: string | number; data?: Record<string, unknown> };

export async function buildEnvelope(change: RecordChange, orgId: string, workspaceId: string): Promise<AdmetosEnvelope> {
  const subject = objectUrn(change.kind, change.id);
  const links = (change.links ?? []).slice(0, MAX_LINKS);
  return {
    specversion: "1.0",
    id: await envelopeId(change.at, `${subject}|${change.change}|${change.version ?? ""}`),
    source: `adm://${ADMETOS_APP_ID}`,
    type: eventType(change.change),
    time: new Date(change.at).toISOString(),
    subject,
    datacontenttype: "application/json",
    data: change.change === "task.deleted" ? { workspaceId } : { ...(change.data ?? {}), object: change.card, ...(links.length ? { links } : {}), workspaceId },
    orgid: orgId,
    actortype: "system",
    actorid: ADMETOS_APP_ID
  };
}

export function cardTitle(value: string | null | undefined, fallback: string): string {
  const t = (value ?? "").replace(/\s+/g, " ").trim() || fallback;
  return t.length <= 200 ? t : `${t.slice(0, 199)}…`;
}
