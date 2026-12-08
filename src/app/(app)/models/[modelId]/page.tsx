import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ModelEditor } from "@/components/models/model-editor";
import { checkReport } from "@/domain/dynamics/report";
import { createModelService } from "@/domain/dynamics/service";
import { can } from "@/domain/permissions";
import { getWorkflowApp } from "@/lib/api/workflow";

type Props = { params: Promise<{ modelId: string }> };

export const metadata: Metadata = { title: "System model" };

export default async function ModelPage({ params }: Props) {
  const { modelId } = await params;
  const { ctx, repositories } = await getWorkflowApp();
  const model = await createModelService(repositories).get(ctx, modelId).catch(() => null);
  if (!model) notFound();
  return <ModelEditor model={model} check={checkReport(model.graph)} canEdit={can(ctx.role, "workflows.edit")} />;
}
