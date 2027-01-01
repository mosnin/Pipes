import { assignment, type Assignment, type AssignmentBook } from "../../../../integrations/fabric1/assignment.mjs";
import type { FleetRequest, FleetRole, Job, Ready } from "../../../../integrations/fabric1/fleet.mjs";
import example from "../../../../docs/product/fleet-plan.json";

export type { Assignment, AssignmentBook, FleetRequest, FleetRole, Job, Ready };
export type Apply = (plan: Assignment, name: string) => void;
export const demo = () => structuredClone(example) as FleetRequest;
export function shift(): FleetRequest {
  return {
    format: "fabric1.fleet.v1",
    priority: "access",
    limits: { roles:12, perRole:8, bytes:12000, reads:0 },
    apart: [["desk_01","desk_02"]],
    jobs: Array.from({length:96},(_,i) => ({
      id:"desk_" + String(i+1).padStart(2,"0"), mode:"read", zone:"service", skills:["simulate-events"]
    }))
  };
}
export const number = (n: number) => n.toLocaleString("en-US");
export const title = (id: string) => id[0].toUpperCase() + id.slice(1).replaceAll("_", " ").replaceAll("-", " ");
export const matches = (book: AssignmentBook, job: Job) => assignment(book, { mode: job.mode, skills: job.skills });

const reasons: Record<string, string> = {
  check_jobs: "Supply a fleet request with 1 to 96 jobs.",
  check_limits: "Set whole numbers within the limits shown on each field.",
  check_ids: "Use distinct job IDs and valid zones. Start with a lowercase letter. Use at most 48 lowercase letters, digits, underscores or hyphens.",
  check_separation: "Separate two distinct jobs. Include each pair once.",
  check_skills_and_mode: "Select one to eight different skills and an access mode.",
  no_read_step: "One of these procedures has no read step. Remove it or arrange separate approval for task access.",
  split_assignment: "Split the assignment into smaller jobs. One assignment allows up to 24 tools.",
  job_count: "The job limit per role is too low.",
  different_zones: "Their trust zones differ.",
  different_modes: "One job requests read access and the other requests task access.",
  separate: "An explicit rule keeps these jobs apart.",
  different_authority: "The required capabilities or tools that change data differ.",
  skill_count: "The combined role needs more than eight skills.",
  tool_count: "The role needs more than 24 tools.",
  bytes: "The definitions exceed the per-role limit.",
  reads: "At least one job would receive too many extra reads."
};
export const reason = (key: string) => reasons[key] ?? "Review the input against the current kit.";

export function save(name: string, value: unknown) {
  const href = URL.createObjectURL(new Blob([JSON.stringify(value,null,2) + "\n"], { type:"application/json" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}
