import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiveCloud } from "@/components/cloud/data";
import { LoopView } from "@/components/loops/loop-view";
import { listSkills } from "@/lib/skills/catalog";
import { can } from "@/domain/permissions";
import { getWorkflowApp } from "@/lib/api/workflow";

type Props = { params: Promise<{ loopId: string }> };

export const metadata: Metadata = { title: "Loop" };

export default async function LoopPage({ params }: Props) {
  const { loopId } = await params;
  const { ctx, workflow } = await getWorkflowApp();
  const loop = await workflow.loops.get(ctx, loopId).catch(() => null);
  if (!loop) notFound();
  const versions = await workflow.loops.history(ctx, loop.id);
  return <LiveCloud><div className="cloud"><LoopView skills={listSkills().map(({ name }) => ({ name }))} loop={loop} versions={versions}
    canManage={ctx.actorType === "user" && can(ctx.role, "loops.manage")}
    edit={can(ctx.role, "workflows.edit")} operate={can(ctx.role, "runs.operate")} /></div></LiveCloud>;
}
