import type { Metadata } from "next";
import { ModelsIndex } from "@/components/models/models-index";
import { MODEL_TEMPLATES } from "@/domain/dynamics/archetypes";
import { createModelService } from "@/domain/dynamics/service";
import { can } from "@/domain/permissions";
import { getWorkflowApp } from "@/lib/api/workflow";

export const metadata: Metadata = { title: "Models" };

export default async function ModelsPage() {
  const { ctx, repositories } = await getWorkflowApp();
  const models = await createModelService(repositories).list(ctx);
  const templates = MODEL_TEMPLATES.map(({ id, name, term, summary }) => ({ id, name, term, summary }));
  return <ModelsIndex models={models} templates={templates} canEdit={can(ctx.role, "workflows.edit")} />;
}
