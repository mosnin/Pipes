import { MODEL_TEMPLATES, TERM_CATEGORIES, TERMS, REFERENCE_VOCABULARY, findTerm, agentObservation, simulate, type SystemGraph } from "@/domain/dynamics";
import { readGraph, readRunOptions as runOptions } from "@/lib/api/dynamics";
import { checkReport, explainModel, runReport } from "@/domain/dynamics/report";
import { createModelService, summarize } from "@/domain/dynamics/service";
import { RunError } from "@/domain/runs/engine";
import type { McpTool, ToolContext } from "./tools";

/**
 * MCP tools for system models (ADR 0004): read the glossary, start from an
 * archetype, build, check, find loops in, simulate and explain a system. Each
 * analysis tool takes a stored model's id or a graph inline, so an agent can
 * try a structure before saving it. Analysis stores nothing, so it is a read.
 */

const str = (description: string) => ({ type: "string", description });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });

const GRAPH_HELP =
  'A graph is { time: { start, stop, dt, unit }, method: "euler"|"rk4", seed, nodes, edges, annotations }. Node kinds: stock { unit, initial }, flow { unit, equation, nonNegative? }, auxiliary { unit, equation, table? [[x,y],...] }, constant { unit, value }, cloud, agent { rule, binding? { workflowId } }, system { ports, graph? }. Edges: { id, kind: "material"|"information", from, to, polarity: "+"|"-"|"?", delay?: { order: 1|3|"pipeline", time } }. A flow runs stock or cloud -> flow -> stock or cloud along material edges; an equation reads only variables linked into it by information edges. Ids are lowercase with underscores.';

const graphArg = { type: "object", description: `Optional instead of modelId: a graph to analyse without saving it. ${GRAPH_HELP}` };
const modelIdArg = str("The model id (sdm_...). Or pass graph instead.");

async function ownedModel(tc: ToolContext, modelId: unknown) {
  const model = await createModelService(tc.repositories).get(tc.ctx, String(modelId ?? ""));
  // A token scoped to one workflow sees only the models that explain it.
  if (tc.ctx.systemScope && model.workflowId !== tc.ctx.systemScope) throw new RunError("not_found", "Model not found.");
  return model;
}

async function graphOf(tc: ToolContext, args: Record<string, unknown>): Promise<SystemGraph> {
  if (args.graph !== undefined) return readGraph(args.graph);
  if (args.modelId === undefined) throw new RunError("bad_request", "Pass a modelId or a graph.");
  return (await ownedModel(tc, args.modelId)).graph;
}

const RUN_ARGS = {
  method: { type: "string", enum: ["euler", "rk4"], description: "Optional. Integration method; the model's own by default." },
  dt: { type: "number", description: "Optional. Time step." },
  stop: { type: "number", description: "Optional. When to stop." },
  overrides: { type: "object", description: "Optional. Constant values to use for this run, by constant id. Nothing is saved." }
};

export const MODEL_TOOLS: McpTool[] = [
  {
    name: "get_glossary",
    title: "Read the system dynamics glossary",
    description: "The system dynamics terms Pipes uses, each with a definition, notation, where Pipes uses it and related terms. Pass term (an id, name or alias) for one, or category for a group; with neither you get every term's id, name and category.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ term: str("Optional. A term id, name or alias, such as stock, level or RK4."), category: str(`Optional. One of ${TERM_CATEGORIES.map((c) => c.id).join(", ")}.`) }),
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      if (args.term !== undefined) {
        const t = findTerm(String(args.term));
        if (!t) throw new RunError("not_found", "No term by that name. Call get_glossary with no arguments for the list.");
        return { term: t, reference: REFERENCE_VOCABULARY.citation };
      }
      if (args.category !== undefined) return { terms: TERMS.filter((t) => t.category === args.category), reference: REFERENCE_VOCABULARY.citation };
      return { categories: TERM_CATEGORIES, terms: TERMS.map((t) => ({ id: t.id, name: t.name, category: t.category })), reference: REFERENCE_VOCABULARY.citation };
    }
  },
  {
    name: "list_model_templates",
    title: "List model templates",
    description: "Ready system models: the system archetypes and an agent-run queue, each with its loops labelled. Pass an id to create_model as templateId.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    handler: async () => ({ templates: MODEL_TEMPLATES.map((t) => ({ id: t.id, name: t.name, term: t.term, category: t.category, summary: t.summary, focus: t.focus })) })
  },
  {
    name: "list_models",
    title: "List system models",
    description: "The system models in this workspace: stock and flow models with their feedback loops.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    handler: async (_args, tc) => {
      const models = await createModelService(tc.repositories).list(tc.ctx);
      return { models: models.filter((m) => !tc.ctx.systemScope || m.workflowId === tc.ctx.systemScope) };
    }
  },
  {
    name: "get_model",
    title: "Get a system model",
    description: "A model's graph and rev, with its problems and loops. Send rev back with update_model.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ modelId: str("The model id.") }, ["modelId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const model = await ownedModel(tc, args.modelId);
      return { ...summarize(model), graph: model.graph, check: checkReport(model.graph) };
    }
  },
  {
    name: "check_model",
    title: "Check a system model and find its loops",
    description: "Validate a model as system dynamics and list its feedback loops, each labelled R (reinforcing) or B (balancing), plus its boundary chart and agents. Errors mean it will not simulate; warnings are advice.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ modelId: modelIdArg, graph: graphArg }),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => checkReport(await graphOf(tc, args))
  },
  {
    name: "simulate_model",
    title: "Simulate a system model",
    description: "Run a model and get every variable over time, each one's behaviour mode, the loops with polarities inferred where none was drawn, and which loop dominates when. Deterministic for a seed. Saves nothing.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ modelId: modelIdArg, graph: graphArg, ...RUN_ARGS, points: { type: "number", description: "Optional. Samples per series, 10 to 2000 (200 by default)." } }),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => runReport(await graphOf(tc, args), runOptions(args), typeof args.points === "number" ? args.points : 200)
  },
  {
    name: "explain_model",
    title: "Explain a system model",
    description: "A plain account of a model: its loops, how each stock behaves and which loop dominates when, with the glossary terms it uses. Every sentence is computed from the model.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ modelId: modelIdArg, graph: graphArg, ...RUN_ARGS }),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => explainModel(await graphOf(tc, args), runOptions(args))
  },
  {
    name: "get_agent_observation",
    title: "See what an agent node sees",
    description: "Exactly what an agent node in a model sees at a time in a run: the values on its information links (late where a link is delayed) and nothing else, and what it decides. Hand this to the agent that plays the node.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ modelId: modelIdArg, graph: graphArg, agentId: str("The agent node's id."), time: { type: "number", description: "Optional. The model time to observe at; the end of the run by default." }, ...RUN_ARGS }, ["agentId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const graph = await graphOf(tc, args);
      const run = simulate(graph, runOptions(args));
      if (!run.ok) throw new RunError("bad_request", run.problems.filter((p) => p.severity === "error").map((p) => p.message).join(" "));
      const k = typeof args.time === "number" ? run.times.findIndex((t) => t >= (args.time as number) - 1e-9) : run.times.length - 1;
      const seen = agentObservation(graph, String(args.agentId ?? ""), run, k < 0 ? run.times.length - 1 : k);
      if (!seen) throw new RunError("not_found", "No agent node has that id.");
      return seen;
    }
  },
  {
    name: "create_model",
    title: "Create a system model",
    description: `Create a model from a template (templateId), a graph, or blank. It is saved even with errors, so it can be built in steps; it simulates once check_model shows none. ${GRAPH_HELP}`,
    capability: "systems:write",
    effect: "write",
    inputSchema: obj({ name: str("A short name."), description: str("Optional. The question the model answers."), templateId: str("Optional. A template id from list_model_templates."), graph: { type: "object", description: "Optional. The graph." }, workflowId: str("Optional. The workflow this model explains."), loopId: str("Optional. The loop whose feedback this model draws.") }, ["name"]),
    handler: async (args, tc) => {
      if (tc.ctx.systemScope && args.workflowId !== tc.ctx.systemScope) throw new RunError("bad_request", "This token is scoped to one workflow: pass it as workflowId.");
      const model = await createModelService(tc.repositories).create(tc.ctx, args);
      return { ...summarize(model), check: checkReport(model.graph) };
    }
  },
  {
    name: "update_model",
    title: "Update a system model",
    description: "Replace a model's graph, name or description. Pass the rev from get_model; if someone saved since, the update is refused and you read it again.",
    capability: "systems:write",
    effect: "write",
    inputSchema: obj({ modelId: str("The model id."), rev: { type: "number", description: "The rev you read." }, name: str("Optional."), description: str("Optional."), graph: { type: "object", description: "Optional. The whole new graph." } }, ["modelId", "rev"]),
    handler: async (args, tc) => {
      const model = await ownedModel(tc, args.modelId);
      const updated = await createModelService(tc.repositories).update(tc.ctx, model.id, args);
      return { ...summarize(updated), check: checkReport(updated.graph) };
    }
  },
  {
    name: "delete_model",
    title: "Delete a system model",
    description: "Delete a model. It cannot be brought back.",
    capability: "systems:write",
    effect: "destructive",
    inputSchema: obj({ modelId: str("The model id.") }, ["modelId"]),
    annotations: { destructiveHint: true },
    handler: async (args, tc) => {
      const model = await ownedModel(tc, args.modelId);
      await createModelService(tc.repositories).remove(tc.ctx, model.id);
      return { deleted: model.id };
    }
  }
];
