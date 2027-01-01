import { authorize } from "@/domain/cloud/catalog";
import { apiError, HttpError } from "@/lib/api/errors";
import { liveUpdates } from "@/lib/cloud/live";
import { getServerApp } from "@/lib/composition/server";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(request: Request) {
  try {
    const { ctx, runtimeMode } = await getServerApp({ passive: true });
    authorize(ctx);
    if (new URL(request.url).searchParams.get("workspace") !== ctx.workspaceId) {
      throw new HttpError(409, "workspace_changed", "Reopen this workspace.");
    }
    return new Response(liveUpdates(ctx.workspaceId, runtimeMode === "provider", request.signal), {
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" }
    });
  } catch (error) {
    return apiError(error);
  }
}
