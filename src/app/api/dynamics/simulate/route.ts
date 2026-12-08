import { assertCan } from "@/domain/permissions";
import { runReport } from "@/domain/dynamics/report";
import { readGraph, readRunOptions } from "@/lib/api/dynamics";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

/** Simulate an unsaved graph, so the editor can run what is on screen before saving. */
export async function POST(request: Request) {
  try {
    const { ctx } = await getWorkflowApp();
    assertCan(ctx, "workflows.view");
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(runReport(readGraph(body.graph), readRunOptions(body), typeof body.points === "number" ? body.points : 200));
  } catch (error) {
    return workflowError(error);
  }
}
