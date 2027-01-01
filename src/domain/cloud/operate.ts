import { z } from "zod";
import { objectUrn } from "@/lib/admetos/events-contract";
import { invalid, type Plan, type Task } from "./plan";
import type { Version } from "./records";
import { checkTransfer } from "./shared-text";

/** The get_system response is a proposed create_process argument object. It never
 * writes to an external list and does not grant rights in the receiving app. */
export const operateSchema = z.strictObject({
  listId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,128}$/),
  mode: z.enum(["checklist", "supervision"])
});
export type Destination = z.infer<typeof operateSchema>;

const signoff = (title: string) => ({
  title, criteria: [{ id: "signoff", kind: "approvals" as const, must: true, min: 1, label: "Human approval" }]
});
function description(task: Task) {
  return [task.role, task.instructions, task.doneWhen ? "Acceptance criteria\n" + task.doneWhen : ""].filter(Boolean).join("\n\n");
}

export function checklistLimit(plan: Plan): string | undefined {
  if (plan.tasks.length > 30) return "Operate supports up to 30 ordered steps.";
  for (const [index, task] of plan.tasks.entries()) {
    if (task.toolkit) return "Workspace connection checks stay in Fabric1.";
    if (task.kind === "workflow" || task.skills.length) return "Pinned workflows and assigned skills stay in Fabric1.";
    if (task.effect !== "read") return "External actions require Fabric1 execution controls.";
    if (task.routes || task.merge || task.when || task.waitOnly?.length || task.rule)
      return "Decisions, merges and restricted inputs require the original graph.";
    if (task.needs.length !== (index ? 1 : 0) || index && task.needs[0] !== plan.tasks[index - 1].id)
      return "Only a single ordered chain can become an Operate checklist.";
    if (description(task).length > 2000) return "Operate step descriptions are limited to 2,000 characters.";
  }
}

export function operateProcess(version: Pick<Version, "state" | "id" | "plan">, destination: Destination, sample = false) {
  if (version.state !== "published") invalid("Only published versions can be handed to Operate.");
  const parsed = operateSchema.safeParse(destination);
  if (!parsed.success) invalid("Choose a destination list and handoff mode.");
  const { listId, mode } = parsed.data;
  const { plan, id } = version;
  if (!sample && !/^bp_[a-f0-9]{32}$/.test(id)) invalid("Select a saved Fabric1 version.");
  if (mode === "checklist") {
    const blocked = checklistLimit(plan);
    if (blocked) invalid(blocked + " Use supervision instead.");
  }
  const steps = mode === "checklist" ? plan.tasks.map((task) => ({
    title: task.title, description: description(task),
    ...(task.kind === "approval" ? { gate: signoff(task.title) } : {})
  })) : [
    { title: "Confirm the project brief", description: "Confirm the approved Fabric1 version, budget, data access and person responsible for review.", gate: signoff("Approve the brief") },
    { title: "Track the Fabric1 project", description: "Start or locate the project in Fabric1. Record its reference. Monitor exceptions and resolve approvals there. Keep private inputs in the original workspace." },
    { title: "Review the outcome", description: "Verify the final state, evidence, cost and unresolved actions in Fabric1. Record the outcome and owner of any follow-up.", gate: signoff("Confirm the outcome") }
  ];
  const request = {
    listId: sample ? "sample_list" : listId,
    name: (sample ? "Sample · " : "") + plan.name,
    description: mode === "checklist"
      ? plan.goal + "\n\nManual checklist. Assign roles and verify permissions in Operate. Execution budgets and retry rules stay in Fabric1."
      : "Coordinate a reviewed Fabric1 project. Its graph, permissions, inputs and execution stay in Fabric1.",
    steps,
    ...(sample ? {} : { sourceUrn: objectUrn("blueprint", id), sourceVersion: id })
  };
  checkTransfer(request);
  return request;
}
