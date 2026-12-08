import { notFound, redirect } from "next/navigation";
import { getWorkflowApp } from "@/lib/api/workflow";
import { locateObject } from "@/lib/admetos/events-contract";

type Props = { params: Promise<{ kind: string; id: string }> };

/**
 * The object URLs the Admetos manifest declares where the real page needs more than the id: an
 * approval step lives on its run, a loop version on its loop. The page it opens checks workspace
 * access; a loop version from another workspace is not found, exactly as a missing one.
 */
export default async function ObjectPage({ params }: Props) {
  const { kind, id } = await params;
  if (kind === "loop_version") {
    const { ctx, workflow } = await getWorkflowApp();
    const version = await workflow.loops.findVersion(ctx, id).catch(() => null);
    if (!version) notFound();
    redirect(`/loops/${version.loopId}`);
  }
  const path = locateObject(kind, id);
  if (!path) notFound();
  redirect(path);
}
