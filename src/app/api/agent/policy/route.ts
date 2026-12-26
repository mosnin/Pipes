import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { AgentPolicyService } from "@/domain/services/agent_policy";
import { can } from "@/domain/permissions";
import { boundedJson } from "@/lib/api/body";
import { requireSystemInWorkspace } from "@/domain/services/object_access";
import { success } from "@/lib/api/response";
import { apiError } from "@/lib/api/errors";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const { ctx, repositories } = await getServerApp();
    const service = new AgentPolicyService(repositories);
    const systemId = searchParams.get("systemId") ?? undefined;
    if (systemId) await requireSystemInWorkspace(repositories, ctx, systemId);
    const policy = await service.getPolicy(ctx, { systemId });
    return NextResponse.json({ ...success(policy), canManage: ctx.actorType === "user" && can(ctx.role, "rails.manage") });
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    const body = await boundedJson(request, 32768) as Parameters<AgentPolicyService["updatePolicy"]>[1];
    const { ctx, repositories } = await getServerApp();
    const service = new AgentPolicyService(repositories);
    return NextResponse.json(success(await service.updatePolicy(ctx, body)));
  } catch (error) { return apiError(error); }
}
