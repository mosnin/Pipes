import { boundedJson } from "@/lib/api/body";
import { HttpError } from "@/lib/api/errors";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

type Params = { params: Promise<{ systemId: string }> };

function revision(request: Request) {
  const raw = new URL(request.url).searchParams.get("rev");
  if (raw === null) return undefined;
  if (!/^(?:-1|[0-9]{1,12})$/.test(raw)) throw new HttpError(400, "invalid_revision", "Provide a valid revision.");
  return Number(raw);
}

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
    if (url.searchParams.has("history")) {
      const history = await workflow.systemGraphs.history(ctx, systemId);
      return ok(history.map(({ id, seq, publishedAt, publishedBy }) => ({ id, seq, publishedAt, publishedBy })));
    }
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
    return ok(await workflow.systemGraphs.saveDraft(ctx, systemId, await boundedJson(request, 524288), revision(request)));
  } catch (error) {
    return workflowError(error);
  }
}

/** Publish the draft. */
export async function POST(request: Request, { params }: Params) {
  try {
    const { systemId } = await params;
    const { ctx, workflow } = await getWorkflowApp();
    return ok(await workflow.systemGraphs.publish(ctx, systemId, revision(request)));
  } catch (error) {
    return workflowError(error);
  }
}
