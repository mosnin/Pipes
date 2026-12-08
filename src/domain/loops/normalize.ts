import { sanitizeWorkflowRails } from "@/domain/rails/validate";
import { canonicalJson } from "@/domain/runs/version";
import { describeCronError } from "@/domain/triggers/cron";
import { getSkill } from "@/lib/skills/catalog";
import { LOOP_AUTONOMY, MEASURE_DIRECTIONS, type LoopMeasure, type LoopTrigger, type LoopVersionContent } from "./types";

/**
 * Turns what a person or an agent sent into loop version content, or refuses. Unlike a panel or a
 * rail, a malformed loop would run, or be graded, for reasons nobody stated, so nothing here is
 * repaired: every problem is named and nothing is stored. Pure; whether the pinned workflow
 * version exists is the service's question.
 */

export type NormalizeResult = { ok: true; value: LoopVersionContent } | { ok: false; problems: string[] };

export const LOOP_LIMITS = { objective: 500, measures: 5, triggers: 10, skills: 10, label: 80, unit: 20, path: 200, sourceArgs: 2000 } as const;

const MEASURE_ID = /^[a-z][a-z0-9_]{0,39}$/;
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const VERSION_ID = /^wfv_[0-9a-f]{32}$/;
const HASH = /^[0-9a-f]{64}$/;
const DURATION = /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$/;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function normalizeMeasure(raw: unknown, at: string, problems: string[]): LoopMeasure | null {
  if (!isRecord(raw)) {
    problems.push(`${at} must be an object.`);
    return null;
  }
  const before = problems.length;
  const id = text(raw.id);
  if (!MEASURE_ID.test(id)) problems.push(`${at}.id must be lowercase letters, digits and underscores, starting with a letter.`);
  const label = text(raw.label);
  if (!label || label.length > LOOP_LIMITS.label) problems.push(`${at}.label must be 1 to ${LOOP_LIMITS.label} characters.`);
  const unit = raw.unit === undefined ? undefined : text(raw.unit);
  if (unit !== undefined && (!unit || unit.length > LOOP_LIMITS.unit)) problems.push(`${at}.unit must be 1 to ${LOOP_LIMITS.unit} characters when given.`);
  const source = isRecord(raw.source) ? raw.source : null;
  const tool = text(source?.tool);
  const path = text(source?.path);
  const args = source?.args === undefined ? {} : source.args;
  if (!source) problems.push(`${at}.source must name a tool, its args and a path.`);
  else {
    if (!TOOL_NAME.test(tool)) problems.push(`${at}.source.tool must be a tool name.`);
    if (!path || path.length > LOOP_LIMITS.path) problems.push(`${at}.source.path must be 1 to ${LOOP_LIMITS.path} characters.`);
    if (!isRecord(args)) problems.push(`${at}.source.args must be an object.`);
    else if (canonicalJson(args).length > LOOP_LIMITS.sourceArgs) problems.push(`${at}.source.args must be at most ${LOOP_LIMITS.sourceArgs} characters as JSON.`);
  }
  const direction = raw.direction;
  if (!MEASURE_DIRECTIONS.includes(direction as never)) problems.push(`${at}.direction must be one of ${MEASURE_DIRECTIONS.join(", ")}.`);
  const target = raw.target;
  if (target !== undefined && (typeof target !== "number" || !Number.isFinite(target))) problems.push(`${at}.target must be a number when given.`);
  const horizon = text(raw.horizon);
  if (!DURATION.test(horizon)) problems.push(`${at}.horizon must be an ISO 8601 duration, for example P7D.`);
  if (problems.length > before) return null;
  return {
    id,
    label,
    ...(unit !== undefined ? { unit } : {}),
    source: { tool, args: JSON.parse(canonicalJson(args)) as Record<string, unknown>, path },
    direction: direction as LoopMeasure["direction"],
    ...(target !== undefined ? { target: target as number } : {}),
    horizon
  };
}

function normalizeTrigger(raw: unknown, at: string, problems: string[]): LoopTrigger | null {
  if (!isRecord(raw)) {
    problems.push(`${at} must be an object.`);
    return null;
  }
  if (raw.type === "manual") return { type: "manual" };
  if (raw.type === "schedule") {
    const cron = text(raw.cron);
    const tz = text(raw.tz);
    const cronError = cron ? describeCronError(cron) : "a cron expression is required";
    if (cronError) problems.push(`${at}.cron: ${cronError}.`);
    if (!tz || !validZone(tz)) problems.push(`${at}.tz must be an IANA time zone, for example Europe/Paris.`);
    return cronError || !tz || !validZone(tz) ? null : { type: "schedule", cron, tz };
  }
  if (raw.type === "event" || raw.type === "condition") {
    problems.push(`${at}: ${raw.type} triggers are not available yet. Use manual or schedule.`);
    return null;
  }
  problems.push(`${at}.type must be manual or schedule.`);
  return null;
}

export function normalizeLoopVersion(input: unknown): NormalizeResult {
  const problems: string[] = [];
  if (!isRecord(input)) return { ok: false, problems: ["A loop version must be an object."] };

  const objective = text(input.objective).replace(/\s+/g, " ");
  if (!objective || objective.length > LOOP_LIMITS.objective) problems.push(`objective must be 1 to ${LOOP_LIMITS.objective} characters.`);

  const rawMeasures = input.measures === undefined ? [] : input.measures;
  const measures: LoopMeasure[] = [];
  if (!Array.isArray(rawMeasures)) problems.push("measures must be a list.");
  else if (rawMeasures.length > LOOP_LIMITS.measures) problems.push(`A loop has at most ${LOOP_LIMITS.measures} measures.`);
  else
    rawMeasures.forEach((m, i) => {
      const measure = normalizeMeasure(m, `measures[${i}]`, problems);
      if (measure) measures.push(measure);
    });
  const ids = measures.map((m) => m.id);
  if (new Set(ids).size !== ids.length) problems.push("Each measure id is used once.");

  const workflow = isRecord(input.workflow) ? input.workflow : null;
  const workflowId = text(workflow?.workflowId);
  const versionId = text(workflow?.versionId);
  const contentHash = text(workflow?.contentHash);
  if (!workflow || !workflowId) problems.push("workflow.workflowId is required.");
  if (!VERSION_ID.test(versionId)) problems.push("workflow.versionId must be a workflow version id (wfv_ and 32 hex characters).");
  if (!HASH.test(contentHash)) problems.push("workflow.contentHash must be the version's sha256, 64 hex characters.");

  const rawTriggers = input.triggers;
  const triggers: LoopTrigger[] = [];
  if (!Array.isArray(rawTriggers) || rawTriggers.length < 1 || rawTriggers.length > LOOP_LIMITS.triggers) problems.push(`triggers must list 1 to ${LOOP_LIMITS.triggers} triggers.`);
  else
    rawTriggers.forEach((t, i) => {
      const trigger = normalizeTrigger(t, `triggers[${i}]`, problems);
      if (trigger) triggers.push(trigger);
    });
  if (triggers.filter((t) => t.type === "manual").length > 1) problems.push("A loop has at most one manual trigger.");
  const keys = triggers.map((t) => canonicalJson(t));
  if (new Set(keys).size !== keys.length) problems.push("Each trigger is listed once.");

  const autonomy = input.autonomy;
  if (autonomy === "act") problems.push("autonomy act is not available yet. Use propose or act_with_approval.");
  else if (!LOOP_AUTONOMY.includes(autonomy as never)) problems.push(`autonomy must be one of ${LOOP_AUTONOMY.join(", ")}.`);

  let rails: LoopVersionContent["rails"];
  if (input.rails !== undefined) {
    rails = sanitizeWorkflowRails(input.rails);
    if (!rails || canonicalJson(rails) !== canonicalJson(input.rails)) problems.push("rails may hold only budgets (maxSteps, maxDurationMs, maxCostMicros) and concurrency (maxActiveRuns), each a positive whole number within its limit.");
  }

  const rawSkills = input.skills === undefined ? [] : input.skills;
  const skills: string[] = [];
  if (!Array.isArray(rawSkills) || rawSkills.length > LOOP_LIMITS.skills) problems.push(`skills must list at most ${LOOP_LIMITS.skills} skill names.`);
  else
    for (const name of rawSkills) {
      if (typeof name !== "string" || !getSkill(name)) problems.push(`skills: ${String(name)} is not a skill Pipes has.`);
      else if (!skills.includes(name)) skills.push(name);
    }

  const known = new Set(["objective", "measures", "workflow", "triggers", "autonomy", "rails", "skills"]);
  for (const key of Object.keys(input)) if (!known.has(key)) problems.push(`${key} is not part of a loop version.`);

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    value: {
      objective,
      measures,
      workflow: { workflowId, versionId, contentHash },
      triggers,
      autonomy: autonomy as LoopVersionContent["autonomy"],
      ...(rails ? { rails } : {}),
      skills
    }
  };
}
