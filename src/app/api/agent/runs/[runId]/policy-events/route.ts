import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { failure, success } from "@/lib/api/response";
import { AgentRunService } from "@/domain/services/agent_builder";

export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  try {
    const { runId } = await params;
    const { ctx, repositories } = await getServerApp();
    return NextResponse.json(success(await new AgentRunService(repositories).getRunPolicyEvents(ctx, runId)));
  } catch (error) { return NextResponse.json(failure((error as Error).message), { status: 400 }); }
}
