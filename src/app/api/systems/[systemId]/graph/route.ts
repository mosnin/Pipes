import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ systemId: string }> };

/**
 * A system's graph (docs/specs/system-graph-math.md section 4). With `level`,
 * the view from that depth (`which` = draft or published; published when one
 * exists). Without it, the draft, the published version and the draft's problems.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    const url = new URL(request.url);
    const level = url.searchParams.get("level");
    if (level !== null) {
      const which = url.searchParams.get("which");
      return ok(await workflow.systemGraphs.view(ctx, systemId, { level: Number(level), ...(which === "draft" || which === "published" ? { which } : {}) }));
    }
    return ok(await workflow.systemGraphs.get(ctx, systemId));
  } catch (error) {
    return workflowError(error);
  }
}

/** Save the draft: `{ graph, templates }`. */
export async function PUT(request: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    return ok(await workflow.systemGraphs.saveDraft(ctx, systemId, await request.json().catch(() => null)));
  } catch (error) {
    return workflowError(error);
  }
}

/** Publish the draft. */
export async function POST(_request: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    return ok(await workflow.systemGraphs.publish(ctx, systemId));
  } catch (error) {
    return workflowError(error);
  }
}
