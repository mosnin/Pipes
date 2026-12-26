import { boundedJson } from "@/lib/api/body";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";

/**
 * Observations of a system (ADR 0006). GET `?systemId=&from=&to=&traceId=`
 * returns the observed graph for the window compared with the designed
 * workflow, and one trace expanded when `traceId` is given. POST
 * `{ systemId, source, payload }` ingests: `source` is `pipes` (trace-model
 * observations), `journal` (`payload: { runId }`), `otlp` (an OTLP JSON
 * export request), `langfuse` (an observation export) or `bus` (CloudEvents,
 * kept as lineage only). PUT `{ systemId, names }` stores a confirmed mapping
 * from observation names to nodes.
 */

export async function GET(request: Request) {
  try {
    const { ctx, workflow } = await getWorkflowApp();
    const q = new URL(request.url).searchParams;
    const opt = (k: string) => q.get(k) ?? undefined;
    return ok(await workflow.observability.graph(ctx, q.get("systemId") ?? "", { from: opt("from"), to: opt("to"), traceId: opt("traceId") }));
  } catch (error) {
    return workflowError(error);
  }
}

export async function POST(request: Request) {
  try {
    const { ctx, workflow } = await getWorkflowApp();
    const body = (await boundedJson(request, 1048576)) as { systemId?: string; source?: string; payload?: unknown } | null;
    const systemId = String(body?.systemId ?? "");
    if (body?.source === "bus") return ok(await workflow.observability.recordLineage(ctx, systemId, body.payload));
    return ok(await workflow.observability.record(ctx, systemId, { source: body?.source as never, payload: body?.payload }));
  } catch (error) {
    return workflowError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const { ctx, workflow } = await getWorkflowApp();
    const body = (await boundedJson(request, 1048576)) as { systemId?: string; names?: unknown } | null;
    return ok(await workflow.observability.bindNames(ctx, String(body?.systemId ?? ""), body?.names));
  } catch (error) {
    return workflowError(error);
  }
}
