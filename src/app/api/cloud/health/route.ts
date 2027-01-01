import { api } from "../../../../../convex/_generated/api";
import { getWorkflowApp, ok, workflowError } from "@/lib/api/workflow";
import { authorize } from "@/domain/cloud/catalog";
import { getConvexHttpClient } from "@/lib/convex/httpClient";
import { store } from "@/lib/convex/store";
import { graphConfig } from "@/lib/cloud/aura";
import { resolveAuthMode } from "@/lib/auth";
import { admetosBusConfig } from "@/lib/admetos/bus";
import type { OutboxRow } from "@/lib/admetos/outbox";

function localDelivery(workspace: string) {
  const db = store.readDb();
  const rows = db.admetosOutbox.filter((item) => item.workspaceId === workspace);
  const bucket = (status: OutboxRow["status"]) => rows.filter((item) => item.status === status);
  const sent = bucket("sent");
  return {
    configured: !!admetosBusConfig(),
    linked: db.workspaces.some((w) => w.id === workspace && !!w.admetosOrgId),
    pending: bucket("pending").length, dead: bucket("dead").length, sent: sent.length,
    lastSentAt: sent.reduce((last, row) => Math.max(last, row.sentAt ?? 0), 0)
  };
}

export async function GET() {
  try {
    const { workflow, ctx, runtimeMode } = await getWorkflowApp();
    authorize(ctx);
    const [delivery, retention, usage] = await Promise.all([
      runtimeMode === "provider" ? getConvexHttpClient().query(api.documents.deliveryStats, { workspaceId: ctx.workspaceId }) : localDelivery(ctx.workspaceId),
      workflow.observability.retention(ctx),
      workflow.usage.summary(ctx.workspaceId, ctx.plan)
    ]);
    return ok({ auth: resolveAuthMode(), storage: runtimeMode === "provider" ? "Convex" : "Local",
      graph: !!graphConfig(), appEvents: !!admetosBusConfig(), delivery, retention, usage });
  } catch (e) {
    return workflowError(e);
  }
}
