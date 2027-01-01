import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { resolveAuthMode } from "@/lib/auth";
import { DEV_WORKSPACE_COOKIE, createLocalWorkspace, localWorkspaces } from "@/lib/auth/workspace";
import { ADMETOS_SWITCH_PATH } from "@/lib/admetos/config";
import { apiError, HttpError } from "@/lib/api/errors";

export async function GET() {
  try {
    const { identity, ctx } = await getServerApp();
    const mode = resolveAuthMode();
    const local = mode === "mock" && process.env.NODE_ENV === "development";
    return NextResponse.json({
      current: ctx.workspaceId,
      picker: mode === "admetos" ? ADMETOS_SWITCH_PATH : null,
      local,
      workspaces: local ? localWorkspaces(identity.externalId) : [{ id: ctx.workspaceId, name: ctx.workspaceName, role: ctx.role }]
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    // A browser must never be able to set a workspace id on an Admetos session.
    if (process.env.NODE_ENV !== "development" || resolveAuthMode() !== "mock") {
      throw new HttpError(403, "issuer_required", "Choose your workspace through Admetos Accounts.");
    }
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new HttpError(415, "json_required", "Use JSON.");
    const { identity } = await getServerApp();
    const data = await request.json();
    const choices = localWorkspaces(identity.externalId);
    const id = typeof data?.name === "string"
      ? createLocalWorkspace(identity.externalId, data.name) : choices.find((w) => w.id === data?.workspaceId)?.id;
    if (!id) throw new HttpError(400, "invalid_workspace", "Choose a workspace you belong to or give it a name.");
    const response = NextResponse.json({ current: id });
    response.cookies.set(DEV_WORKSPACE_COOKIE, id, { httpOnly: true, sameSite: "strict", path: "/" });
    return response;
  } catch (error) {
    return apiError(error);
  }
}
