import { assertCan } from "@/domain/permissions";
import { checkReport } from "@/domain/dynamics/report";
import { readGraph } from "@/lib/api/dynamics";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

/** Check an unsaved graph: problems, loops, boundary. The editor calls this as you draw. */
export async function POST(request: Request) {
  try {
    const { ctx } = await getWorkflowApp();
    assertCan(ctx, "workflows.view");
    const body = (await request.json().catch(() => ({}))) as { graph?: unknown };
    return ok(checkReport(readGraph(body.graph)));
  } catch (error) {
    return workflowError(error);
  }
}
