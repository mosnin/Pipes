import { z } from "zod";
import { invalid, planOf, type Plan } from "./plan";
import { fromChecklist } from "./procedures";
import { fromPoggle } from "./poggle";
import { checkedJson } from "./rule";
import { checkSharedText, checkTransfer } from "./shared-text";

export const SYSTEM_FORMAT = "fabric1.system.v1" as const;
export const MAX_IMPORT_BYTES = 524288;
const envelope = z.strictObject({ format: z.literal(SYSTEM_FORMAT), plan: z.unknown() });
export type SystemFile = { format: typeof SYSTEM_FORMAT; plan: Plan };
export type Prepared = {
  source: "Fabric1" | "Poggle" | "Everest";
  plan: Plan;
  slots: { id: string; tasks: string[] }[];
  notes: string[];
};

/** Export only a plan. Repeated references share one slot and never contain a source workflow ID. */
export function portable(plan: Plan): SystemFile {
  const slots = new Map<string, string>();
  const checked = planOf(plan);
  const tasks = checked.tasks.map((task) => {
    const key = task.workflowId;
    if (!key) return task;
    if (!slots.has(key)) slots.set(key, "workflow_" + (slots.size + 1));
    return { ...task, workflowId: slots.get(key)! };
  });
  if (slots.size > 16) invalid("A system can reference up to 16 workflows.");
  const copy = { ...checked, tasks };
  checkTransfer(copy);
  return { format: SYSTEM_FORMAT, plan: copy };
}

export function parseSystemFile(text: string) {
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES)
    invalid("Choose a JSON file up to 512 KiB.");
  const value = checkedJson(text.replace(/^\uFEFF/, ""), true);
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Check the JSON for duplicate keys, invalid numbers or excessive nesting.");
  return value;
}

export function prepareImport(value: unknown, includeText = false, assist = false): Prepared {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Choose a system file, Poggle graph or procedure.");
  const isPlan = "format" in value || "tasks" in value;
  const isGraph = "graph" in value || "nodes" in value || "edges" in value;
  const isSop = "sop" in value || "steps" in value && "category" in value;
  if (Number(isPlan) + Number(isGraph) + Number(isSop) > 1) invalid("Import one source format at a time.");
  if (isSop) {
    if (includeText) invalid("Poggle prompt settings do not apply to checklists.");
    const converted = fromChecklist("sop" in value ? value.sop : value, assist);
    checkTransfer(converted.plan);
    return { source: "Everest", ...converted, slots: [] };
  }
  if (assist) invalid("Assisted preparation is available for checklists only.");
  if (isPlan) {
    if (includeText) invalid("Poggle prompt settings do not apply to a Fabric1 system.");
    const file = envelope.safeParse(value);
    if ("format" in value && !file.success) invalid("Choose a Fabric1 system v1 file with no additional records.");
    const plan = planOf(file.success ? file.data.plan : value);
    const normalized = portable(plan);
    const slots = new Map<string, string[]>();
    for (const task of normalized.plan.tasks) {
      if (task.workflowId) slots.set(task.workflowId, [...(slots.get(task.workflowId) ?? []), task.title]);
    }
    const notes = ["Review instructions, skills, cost limits and approval paths before saving. The source version and approvals do not transfer."];
    if (slots.size) notes.push("Bind each workflow to a local version. Saving pins the destination graph.");
    if(plan.tasks.some(task=>task.toolkit))notes.push("Only toolkit names transfer. Check workspace access before publication.");
    if (plan.tasks.some((task) => task.effect === "external")) notes.push("This plan contains external actions. Check each approval and connection before publication.");
    return { source: "Fabric1", plan: normalized.plan, slots: [...slots].map(([id, tasks]) => ({ id, tasks })), notes };
  }
  const converted = fromPoggle(value, includeText);
  checkTransfer(converted.plan);
  return { source: "Poggle", ...converted, slots: [] };
}

/** A binding is resolved and authorized again by the destination catalog on save. */
export function bindImport(prepared: Prepared, bindings: Record<string, string>): Plan {
  const keys = new Set(prepared.slots.map((s) => s.id));
  if (Object.keys(bindings).some((key) => !keys.has(key))) invalid("Remove the unknown workflow binding.");
  const tasks = prepared.plan.tasks.map((t) => {
    const slot = t.workflowId;
    if (!slot) return t;
    if (!keys.has(slot) || !Object.hasOwn(bindings, slot) || !bindings[slot]?.trim()) invalid("Choose a local workflow for every binding.");
    return { ...t, workflowId: bindings[slot] };
  });
  const plan = planOf({ ...prepared.plan, tasks });
  checkSharedText(plan);
  return plan;
}
