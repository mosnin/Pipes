import { NextResponse } from "next/server";
import { createWorkflowServices } from "@/domain/workflow";
import { getRepositories } from "@/lib/composition/server";

/**
 * Deletes observations and bus lineage older than each workspace's retention
 * window (ADR 0006; the trust settings' `observationRetentionDays`, thirty
 * days unless set). Call it daily with `Authorization: Bearer $CRON_SECRET`.
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized", message: "Set CRON_SECRET and send it as a bearer token." }, { status: 401 });
  }
  const workflow = createWorkflowServices(getRepositories());
  return NextResponse.json({ ok: true, data: await workflow.observability.sweepAll() });
}

export const GET = handle;
export const POST = handle;
