import { claimWindow } from "@/domain/studio/sweep/claims";
import { recovery } from "@/lib/convex/recovery";
import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { admetosStore } from "@/lib/admetos/server";
import { installationFacts } from "@/lib/admin/installation";
import { success } from "@/lib/api/response";
import { apiError } from "@/lib/api/errors";

export async function GET(request: Request) {
  try {
    const { ctx, services, identity, repositories } = await getServerApp();
    services.access.ensureInternalOperator(identity);
    const url = new URL(request.url);
    const since = url.searchParams.get("since") ?? undefined;
    const summary = await services.release.summary(ctx, { since });
    const installation = await installationFacts(ctx.workspaceId, admetosStore(), repositories?.documents ?? {});
    return NextResponse.json(success({ ...summary, installation, storageRecovery: recovery.report(), sweepClaims: claimWindow.report(), checkedAt: new Date().toISOString() }), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error, 403);
  }
}
