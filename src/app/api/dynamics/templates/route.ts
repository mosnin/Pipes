import { MODEL_TEMPLATES } from "@/domain/dynamics";
import { ok } from "@/lib/api/workflow";

/** Ready models: the system archetypes and an agent-run queue. */
export async function GET() {
  return ok({ templates: MODEL_TEMPLATES });
}
