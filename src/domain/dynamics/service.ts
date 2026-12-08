import crypto from "node:crypto";
import { assertCan } from "@/domain/permissions";
import { RunError } from "@/domain/runs/engine";
import type { Actor } from "@/domain/runs/types";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { templateGraph } from "./archetypes";
import { emptyGraph, normalizeGraph } from "./normalize";
import type { SystemGraph } from "./types";

/**
 * System models on the documents repository (ADR 0004). A model is drafted
 * freely: it is saved whenever its shape is sound, even while it still has
 * system dynamics errors, and it is not simulated until those are gone. Writes
 * are compare and set on `rev`, so two editors never overwrite each other.
 */

export const MODEL_KIND = "system_model";

export type SystemModel = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  graph: SystemGraph;
  /** The template it started from, if any. */
  templateId?: string;
  /** The workflow whose behaviour this model explains, if any. */
  workflowId?: string;
  /** The loop whose feedback structure this model draws, if any. */
  loopId?: string;
  createdBy: Actor;
  createdAt: string;
  updatedAt: string;
  rev: number;
};

export type ModelSummary = Pick<SystemModel, "id" | "name" | "description" | "templateId" | "workflowId" | "loopId" | "updatedAt" | "rev"> & { nodes: number; links: number };

const NAME_MAX = 120;
const DESCRIPTION_MAX = 2000;
const MODELS_PER_WORKSPACE = 500;

const notFound = () => new RunError("not_found", "Model not found.");
const actorOf = (ctx: AppContext): Actor => ({ type: ctx.actorType, id: ctx.actorId });

export function summarize(model: SystemModel): ModelSummary {
  return { id: model.id, name: model.name, description: model.description, templateId: model.templateId, workflowId: model.workflowId, loopId: model.loopId, updatedAt: model.updatedAt, rev: model.rev, nodes: model.graph.nodes.length, links: model.graph.edges.length };
}

function readGraph(input: unknown): SystemGraph {
  const result = normalizeGraph(input);
  if (!result.ok) throw new RunError("bad_request", result.problems.join(" "));
  return result.graph;
}

function readName(value: unknown, fallback?: string): string {
  const name = String(value ?? fallback ?? "").trim().replace(/\s+/g, " ");
  if (!name || name.length > NAME_MAX) throw new RunError("bad_request", `A model name is 1 to ${NAME_MAX} characters.`);
  return name;
}

const optionalId = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value) ? value : undefined);

export function createModelService(repos: RepositorySet) {
  async function audit(ctx: AppContext, action: string, model: SystemModel) {
    await repos.audits.add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId, action, targetType: "system_model", targetId: model.id, outcome: "success" }).catch(() => undefined);
  }

  async function get(ctx: AppContext, modelId: string): Promise<SystemModel> {
    assertCan(ctx, "workflows.view");
    const doc = await repos.documents.get<SystemModel>(MODEL_KIND, String(modelId ?? ""));
    if (!doc || doc.workspaceId !== ctx.workspaceId) throw notFound();
    return doc.data;
  }

  return {
    get,

    async list(ctx: AppContext): Promise<ModelSummary[]> {
      assertCan(ctx, "workflows.view");
      const docs = await repos.documents.list<SystemModel>(MODEL_KIND, { workspaceId: ctx.workspaceId });
      return docs.map((d) => summarize(d.data)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    /** A new model from a template, a graph, or blank. */
    async create(ctx: AppContext, input: { name?: unknown; description?: unknown; templateId?: unknown; graph?: unknown; workflowId?: unknown; loopId?: unknown }): Promise<SystemModel> {
      assertCan(ctx, "workflows.edit");
      const existing = await repos.documents.list(MODEL_KIND, { workspaceId: ctx.workspaceId });
      if (existing.length >= MODELS_PER_WORKSPACE) throw new RunError("quota_exceeded", `A workspace holds at most ${MODELS_PER_WORKSPACE} models.`);
      let graph: SystemGraph;
      let templateId: string | undefined;
      if (input.templateId !== undefined) {
        const fromTemplate = templateGraph(String(input.templateId));
        if (!fromTemplate) throw new RunError("bad_request", "No template has that id. list_model_templates names them.");
        graph = fromTemplate;
        templateId = String(input.templateId);
      } else graph = input.graph === undefined ? emptyGraph() : readGraph(input.graph);
      const at = new Date().toISOString();
      const model: SystemModel = {
        id: `sdm_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
        workspaceId: ctx.workspaceId,
        name: readName(input.name, templateId ? templateId.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()) : undefined),
        description: String(input.description ?? "").slice(0, DESCRIPTION_MAX),
        graph,
        ...(templateId ? { templateId } : {}),
        ...(optionalId(input.workflowId) ? { workflowId: optionalId(input.workflowId) } : {}),
        ...(optionalId(input.loopId) ? { loopId: optionalId(input.loopId) } : {}),
        createdBy: actorOf(ctx),
        createdAt: at,
        updatedAt: at,
        rev: 1
      };
      const result = await repos.documents.commit({ put: { kind: MODEL_KIND, id: model.id, workspaceId: ctx.workspaceId, data: model, expectedRev: -1 } });
      if (!result.ok) throw new RunError("conflict", "Could not create the model. Try again.");
      await audit(ctx, "model.created", model);
      return model;
    },

    /** Replace the graph, name or description. `rev` must be the one you read. */
    async update(ctx: AppContext, modelId: string, input: { rev?: unknown; name?: unknown; description?: unknown; graph?: unknown }): Promise<SystemModel> {
      assertCan(ctx, "workflows.edit");
      const before = await get(ctx, modelId);
      if (input.rev !== undefined && input.rev !== before.rev) throw new RunError("conflict", `The model changed since you read it (now at rev ${before.rev}). Read it again and reapply your change.`);
      const after: SystemModel = {
        ...before,
        ...(input.name !== undefined ? { name: readName(input.name) } : {}),
        ...(input.description !== undefined ? { description: String(input.description).slice(0, DESCRIPTION_MAX) } : {}),
        ...(input.graph !== undefined ? { graph: readGraph(input.graph) } : {}),
        updatedAt: new Date().toISOString(),
        rev: before.rev + 1
      };
      const result = await repos.documents.commit({ put: { kind: MODEL_KIND, id: before.id, workspaceId: ctx.workspaceId, data: after, expectedRev: before.rev } });
      if (!result.ok) throw new RunError("conflict", "The model changed while saving. Read it again and reapply your change.");
      await audit(ctx, "model.updated", after);
      return after;
    },

    async remove(ctx: AppContext, modelId: string): Promise<void> {
      assertCan(ctx, "workflows.edit");
      const model = await get(ctx, modelId);
      await repos.documents.remove(MODEL_KIND, model.id);
      await audit(ctx, "model.deleted", model);
    }
  };
}

export type ModelService = ReturnType<typeof createModelService>;
