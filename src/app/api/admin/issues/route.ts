import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { success } from "@/lib/api/response";
import { feedbackChange, feedbackCategory, feedbackStatus } from "@/domain/validation/feedback";
import { boundedJson } from "@/lib/api/body";
import { apiError } from "@/lib/api/errors";

export async function GET(request: Request) {
  try {
    const { ctx, services, identity } = await getServerApp();
    services.access.ensureInternalOperator(identity.email);
    const url = new URL(request.url);
    const category = feedbackCategory.optional().parse(url.searchParams.get("category") ?? undefined);
    const status = feedbackStatus.optional().parse(url.searchParams.get("status") ?? undefined);
    const data = await services.triage.list(ctx, { category, status, limit: 120 });
    return NextResponse.json(success(data));
  } catch (error) {
    return apiError(error, 403);
  }
}

export async function PATCH(request: Request) {
  try {
    const { ctx, services, identity } = await getServerApp();
    services.access.ensureInternalOperator(identity.email);
    await services.feedback.updateStatus(ctx, feedbackChange.parse(await boundedJson(request, 32768)));
    return NextResponse.json(success({ ok: true }));
  } catch (error) {
    return apiError(error);
  }
}
