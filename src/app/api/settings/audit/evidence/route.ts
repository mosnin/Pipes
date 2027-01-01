import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { createEvidence, signingInfo } from "@/lib/audit/evidence";
import { RequestIssue } from "@/domain/request-issue";
import { apiError } from "@/lib/api/errors";
import { boundedJson } from "@/lib/api/body";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET() {
  try {
    const { ctx } = await getServerApp();
    return NextResponse.json({ ...signingInfo(ctx), workspaceId: ctx.workspaceId }, { headers });
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    const { ctx, repositories } = await getServerApp();
    const expectedWorkspace = request.headers.get("X-Fabric1-Workspace");
    const expectedKey = request.headers.get("X-Fabric1-Key");
    if ((expectedWorkspace && expectedWorkspace !== ctx.workspaceId) || (expectedKey && signingInfo(ctx).kid !== expectedKey))
      throw new RequestIssue("The workspace or signing key changed. Reopen the export and check the fingerprint.", 409);
    const result = await createEvidence(ctx, repositories, await boundedJson(request, 4096));
    return new NextResponse(result.document, { headers: {
      ...headers,
      "Content-Type": "application/jose",
      "Content-Disposition": 'attachment; filename="fabric1-audit-' + result.request + '.jws"',
      "X-Fabric1-Events": String(result.count), "X-Fabric1-Key": result.kid
    } });
  } catch (error) { return apiError(error); }
}
