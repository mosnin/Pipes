import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { success } from "@/lib/api/response";
import { AgentRunService } from "@/domain/services/agent_builder";
import { apiError } from "@/lib/api/errors";

export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  try {
    const { runId } = await params;
    const { ctx, repositories } = await getServerApp();
    return NextResponse.json(success(await new AgentRunService(repositories).getRunPolicyEvents(ctx, runId)));
  } catch (error) { return apiError(error); }
}
