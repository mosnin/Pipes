import { inProfile, requirements, type ToolAccess } from "@/lib/protocol/access";
import { publicFact, type MemoryScope } from "@/domain/memory/service";
import { getSkill, listSkills, renderSkill } from "@/lib/skills/catalog";
import { RunError } from "@/domain/runs/engine";
import type { createBoundedServices } from "@/domain/services/bounded";
import type { WorkflowServices } from "@/domain/workflow";
import { followUpSummary } from "@/domain/loops/follow-up";
import type { Loop } from "@/domain/loops/types";
import { ensureSystemInWorkspace } from "@/lib/api/workflow";
import { AgentToolService } from "@/domain/services/agent_tools";
import { nodeTypeValues } from "@/domain/pipes_schema_v1/schema";
import { ProtocolError } from "@/lib/protocol/errors";
import { summarizeReplay } from "@/domain/observed/service";
import { CLOUD_TOOLS } from "./cloud-tools";
import { STUDIO_TOOLS } from "./studio-tools";
import { MODEL_TOOLS } from "./model-tools";
import { hasCapability, type AgentCapability } from "@/lib/protocol/tokens";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";

type Services = ReturnType<typeof createBoundedServices>;
export type ToolContext = { ctx: AppContext; services: Services; workflow: WorkflowServices; repositories: RepositorySet };

export type ToolEffect = "read" | "write" | "destructive" | "external";

type JsonSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };

export type McpTool = {
  name: string;
  title: string;
  description: string;
  capability: AgentCapability;
  /**
   * What a call does, as the Admetos manifest declares it (ADR 0025): read,
   * write (Pipes can change it back), destructive (it cannot) or external.
   * The gateway trusts only the manifest, and a test holds the two equal.
   */
  effect: ToolEffect;
  inputSchema: JsonSchema;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  handler: (args: Record<string, any>, tc: ToolContext) => Promise<unknown>;
};

const str = (description: string) => ({ type: "string", description });
const obj = (properties: Record<string, unknown>, required: string[] = []): JsonSchema => ({ type: "object", properties, required, additionalProperties: false });

function scope(tc: ToolContext, systemId?: string) {
  if (tc.ctx.systemScope && systemId && tc.ctx.systemScope !== systemId) throw new ProtocolError("SCOPE_VIOLATION", "This token is scoped to another workflow.", 403);
}

async function ownedSystem(tc: ToolContext, systemId: unknown) {
  const id = String(systemId ?? "");
  if (!id) throw new RunError("bad_request", "systemId is required.");
  scope(tc, id);
  await ensureSystemInWorkspace(tc.repositories, tc.ctx, id);
  return id;
}

async function ownedRun(tc: ToolContext, runId: unknown) {
  const run = await tc.workflow.runs.get(tc.ctx, String(runId ?? ""));
  scope(tc, run.systemId);
  return run;
}

async function ownedLoop(tc: ToolContext, loopId: unknown) {
  const loop = await tc.workflow.loops.get(tc.ctx, String(loopId ?? ""));
  if (tc.ctx.systemScope && tc.ctx.systemScope !== loop.systemId) throw new RunError("not_found", "Loop not found.");
  return loop;
}

const loopSummary = (loop: Loop) => ({ id: loop.id, name: loop.name, systemId: loop.systemId, objective: loop.objective, state: loop.state, activeVersionId: loop.activeVersionId, activationId: loop.activationId, latestVersionId: loop.latestVersionId, versionCount: loop.versionCount, updatedAt: loop.updatedAt });

const LOOP_VERSION_HELP =
  'A version is { objective (one sentence), measures (0 to 5: { id, label, unit?, source: { tool, args, path }, direction: up|down|at_most|at_least|unchanged, target?, horizon: ISO 8601 duration such as P7D }), triggers (1 to 10: { type: "manual" } or { type: "schedule", cron, tz }), autonomy: propose|act_with_approval, rails?, skills? }. It pins the workflow as it is now unless you pass workflow.versionId (from get_workflow). Pipes refuses a malformed version and says why; it never repairs one.';

const GRAPH_ACTIONS = ["addNode", "updateNode", "deleteNode", "addPipe", "deletePipe"] as const;
const SCOPE_HELP = 'private: only the person this token acts for (needs memory:private); team: everyone in the workspace; workflow: performers of one workflow.';
const scopeArg = (description: string) => ({ type: "string", enum: ["private", "team", "workflow"], description });
const scopeList = (value: unknown): MemoryScope[] | undefined => (Array.isArray(value) ? value.filter((v): v is MemoryScope => v === "private" || v === "team" || v === "workflow") : undefined);

/** Everything an agent can do in Pipes over MCP. The run tools are the core loop. */
export const MCP_TOOLS: McpTool[] = [
  {
    name: "list_workflows",
    title: "List workflows",
    description: "List the workflows (systems) in this workspace. Use a workflow's id with start_run or get_workflow.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    handler: async (_args, tc) => {
      const systems = await tc.services.systems.list(tc.ctx);
      return systems.filter((s) => !tc.ctx.systemScope || s.id === tc.ctx.systemScope).map((s) => ({ id: s.id, name: s.name, description: s.description, updatedAt: s.updatedAt }));
    }
  },
  {
    name: "get_workflow",
    title: "Get a workflow",
    description: "Get a workflow's steps, routes and per-step instructions, so you can understand the procedure before running it.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ systemId: str("The workflow id.") }, ["systemId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      const frozen = await tc.workflow.runs.snapshot(systemId);
      return { id: systemId, name: frozen.systemName, versionId: frozen.versionId, latestVersion: frozen.versionName, ...frozen.snapshot };
    }
  },
  {
    name: "start_run",
    title: "Start a run",
    description:
      "Start running a workflow. Returns the first step to do. Then loop: do the step, call complete_step, and follow the next step it returns until the run is completed.",
    capability: "runs:write",
    effect: "write",
    inputSchema: obj(
      {
        systemId: str("The workflow id."),
        input: { description: "Optional input for the run, for example the ticket or task being handled." },
        idempotencyKey: str("Optional. Any unique string for this start. If you retry with the same key, you get the same run back instead of a second one.")
      },
      ["systemId"]
    ),
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      const run = await tc.workflow.runs.start(tc.ctx, { systemId, trigger: "mcp", input: args.input, idempotencyKey: args.idempotencyKey ? `mcp:${tc.ctx.actorId}:${args.idempotencyKey}` : undefined });
      return tc.workflow.currentStepWithConnections(tc.ctx, run.id, { withSecrets: hasCapability(tc.ctx.capabilities, "connections:secrets") });
    }
  },
  {
    name: "get_current_step",
    title: "Get the current step",
    description: "Get the step a run is on now: its instructions, how to tell it is done, skills and connections to use, and the routes out of it.",
    capability: "runs:read",
    effect: "read",
    inputSchema: obj({ runId: str("The run id.") }, ["runId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const run = await ownedRun(tc, args.runId);
      return tc.workflow.currentStepWithConnections(tc.ctx, run.id, { withSecrets: hasCapability(tc.ctx.capabilities, "connections:secrets") });
    }
  },
  {
    name: "complete_step",
    title: "Complete the current step",
    description:
      'Report the result of the current step. outcome is "success", "failure", "retry", or the label of a route. When a step has several routes, pass the route label as outcome or a pipe id as next. Returns the next step.',
    capability: "runs:write",
    effect: "write",
    inputSchema: obj(
      {
        runId: str("The run id."),
        nodeId: str("The id of the step you are completing. Guards against completing the wrong step."),
        outcome: str('success, failure, retry, or a route label. Defaults to success.'),
        output: { description: "What the step produced. Later steps receive it." },
        notes: str("Anything a person reviewing the run should know."),
        next: str("A pipe id (or target step id) to take when there are several routes."),
        idempotencyKey: str("Optional. A unique string for this completion. A retry with the same key is recognised and never completes a second step."),
        costMicros: { type: "integer", minimum: 0, description: "Optional. What this step cost you, in micro-dollars (1,000,000 = $1). Counts toward the run's cost limit." },
        remember: {
          type: "array",
          maxItems: 10,
          description: "Optional. Facts worth knowing on later runs of this workflow, one per item: a string, or { text, key?, scope? }. A fact with the key of an existing one replaces it. Needs memory:write; never put secrets here.",
          items: { anyOf: [{ type: "string" }, { type: "object", properties: { text: { type: "string" }, key: { type: "string" }, scope: { type: "string", enum: ["workflow", "team", "private"] } }, required: ["text"] }] }
        }
      },
      ["runId"]
    ),
    handler: async (args, tc) => {
      const run = await ownedRun(tc, args.runId);
      const remember = Array.isArray(args.remember) && args.remember.length ? args.remember : undefined;
      if (remember && tc.ctx.actorType === "agent" && !hasCapability(tc.ctx.capabilities, "memory:write")) throw new ProtocolError("PERMISSION_DENIED", "This token is missing the memory:write capability, so it cannot pass remember. Complete the step without it.", 403);
      const { remembered } = await tc.workflow.completeStep(tc.ctx, run.id, { remember, nodeId: args.nodeId, outcome: args.outcome, output: args.output, notes: args.notes, next: args.next, idempotencyKey: args.idempotencyKey, costMicros: typeof args.costMicros === "number" ? args.costMicros : undefined });
      const next = await tc.workflow.currentStepWithConnections(tc.ctx, run.id, { withSecrets: hasCapability(tc.ctx.capabilities, "connections:secrets") });
      return remembered.length ? { ...next, remembered } : next;
    }
  },
  {
    name: "get_run",
    title: "Get a run",
    description: "Get a run's status and the full record of steps taken so far.",
    capability: "runs:read",
    effect: "read",
    inputSchema: obj({ runId: str("The run id.") }, ["runId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const run = await ownedRun(tc, args.runId);
      const { snapshot: _snapshot, ...rest } = run;
      return rest;
    }
  },
  {
    name: "get_run_events",
    title: "Get a run's journal",
    description: "Get a run's journal: every change to the run in order, with who made it and when. Use afterSeq to read only what happened since you last looked, for example after reconnecting.",
    capability: "runs:read",
    effect: "read",
    inputSchema: obj({ runId: str("The run id."), afterSeq: { type: "integer", minimum: 0, description: "Only events after this sequence number." } }, ["runId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const run = await ownedRun(tc, args.runId);
      const events = await tc.workflow.runs.events(tc.ctx, run.id, Number(args.afterSeq ?? 0));
      return { runId: run.id, rev: run.rev ?? 0, events: events.slice(0, 200) };
    }
  },
  {
    name: "list_runs",
    title: "List runs",
    description: "List recent runs, optionally for one workflow or with one status (running, waiting_approval, completed, failed, canceled).",
    capability: "runs:read",
    effect: "read",
    inputSchema: obj({ systemId: str("Only runs of this workflow."), status: str("Only runs with this status.") }),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const runs = args.systemId ? await tc.workflow.runs.listForSystem(tc.ctx, await ownedSystem(tc, args.systemId)) : await tc.workflow.runs.listForWorkspace(tc.ctx, { status: args.status });
      return runs.filter((r) => (!args.status || r.status === args.status) && (!tc.ctx.systemScope || r.systemId === tc.ctx.systemScope)).slice(0, 50);
    }
  },
  {
    name: "cancel_run",
    title: "Cancel a run",
    description: "Stop a run that should not continue.",
    capability: "runs:write",
    effect: "destructive",
    inputSchema: obj({ runId: str("The run id."), reason: str("Why it was canceled.") }, ["runId"]),
    annotations: { destructiveHint: true },
    handler: async (args, tc) => {
      const run = await ownedRun(tc, args.runId);
      const canceled = await tc.workflow.runs.cancel(tc.ctx, run.id, args.reason);
      return { runId: canceled.id, status: canceled.status };
    }
  },
  {
    name: "list_templates",
    title: "List templates",
    description: "List starter workflow templates.",
    capability: "templates:read",
    effect: "read",
    inputSchema: obj({}),
    annotations: { readOnlyHint: true },
    handler: async (_args, tc) => tc.services.templates.list()
  },
  {
    name: "create_workflow_from_template",
    title: "Create a workflow from a template",
    description: "Create a new workflow from a template id returned by list_templates.",
    capability: "templates:instantiate",
    effect: "write",
    inputSchema: obj({ templateId: str("The template id."), name: str("Name for the new workflow.") }, ["templateId"]),
    handler: async (args, tc) => tc.services.templates.instantiate(tc.ctx, String(args.templateId), args.name)
  },
  {
    name: "export_workflow",
    title: "Export a workflow",
    description: "Export a workflow as a portable pipes_schema_v1 document.",
    capability: "schema:read",
    effect: "read",
    inputSchema: obj({ systemId: str("The workflow id.") }, ["systemId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => tc.services.schema.export(tc.ctx, await ownedSystem(tc, args.systemId))
  },
  {
    name: "import_workflow",
    title: "Import a workflow",
    description: "Create a new workflow from a pipes_schema_v1 document, such as one export_workflow returned. Returns the new workflow id.",
    capability: "import:write",
    effect: "write",
    inputSchema: obj({ schema: str("The pipes_schema_v1 document, as a JSON string.") }, ["schema"]),
    handler: async (args, tc) => {
      if (tc.ctx.systemScope) throw new ProtocolError("SCOPE_VIOLATION", "A token scoped to one workflow cannot create another.", 403);
      const raw = typeof args.schema === "object" && args.schema ? JSON.stringify(args.schema) : String(args.schema ?? "");
      try { JSON.parse(raw); } catch { throw new RunError("bad_request", "schema must be a JSON document."); }
      return tc.services.importExport.importSchema(tc.ctx, raw, "new");
    }
  },
  {
    name: "create_workflow_version",
    title: "Save a named version",
    description: "Save the workflow's current design as a named version in its history.",
    capability: "versions:write",
    effect: "write",
    inputSchema: obj({ systemId: str("The workflow id."), name: str("A name for the version.") }, ["systemId"]),
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      await tc.services.versions.create(tc.ctx, systemId, String(args.name ?? "").trim() || "MCP snapshot");
      return { ok: true };
    }
  },
  {
    name: "edit_workflow_graph",
    title: "Edit a workflow's steps",
    description: "Change one thing in a workflow's design: add, rename or delete a step, or add or delete a connection between two steps. Deleting cannot be undone except by restoring a version.",
    capability: "graph:write",
    effect: "destructive",
    inputSchema: obj({
      systemId: str("The workflow id."),
      action: { type: "string", enum: [...GRAPH_ACTIONS], description: "What to change." },
      nodeId: str("The step, for updateNode and deleteNode."),
      pipeId: str("The connection, for deletePipe."),
      fromNodeId: str("The step a new connection leaves, for addPipe."),
      toNodeId: str("The step a new connection enters, for addPipe."),
      type: { type: "string", enum: [...nodeTypeValues], description: "The step type, for addNode. Defaults to Action." },
      title: str("The step title, for addNode and updateNode."),
      description: str("The step description, for addNode and updateNode.")
    }, ["systemId", "action"]),
    annotations: { destructiveHint: true },
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      const action = String(args.action ?? "");
      if (!(GRAPH_ACTIONS as readonly string[]).includes(action)) throw new RunError("bad_request", `action must be one of ${GRAPH_ACTIONS.join(", ")}.`);
      const bundle = await tc.services.systems.getBundle(tc.ctx, systemId);
      const nodeIn = (id: unknown) => bundle.nodes.some((n) => n.id === id);
      if ((action === "updateNode" || action === "deleteNode") && !nodeIn(args.nodeId)) throw new RunError("not_found", "Step not found in this workflow.");
      if (action === "addPipe" && !(nodeIn(args.fromNodeId) && nodeIn(args.toNodeId))) throw new RunError("not_found", "Both steps must be in this workflow.");
      if (action === "deletePipe" && !bundle.pipes.some((p) => p.id === args.pipeId)) throw new RunError("not_found", "Connection not found in this workflow.");
      if (action === "addNode" && !String(args.title ?? "").trim()) throw new RunError("bad_request", "title is required for addNode.");
      if (args.type !== undefined && !(nodeTypeValues as readonly string[]).includes(String(args.type))) throw new RunError("bad_request", "Unknown step type.");
      const result = await tc.services.graph.mutate(tc.ctx, { action, systemId, nodeId: args.nodeId, pipeId: args.pipeId, fromNodeId: args.fromNodeId, toNodeId: args.toNodeId, type: args.type ?? "Action", title: args.title, description: args.description });
      return { ok: true, id: typeof result === "string" ? result : undefined };
    }
  },
  {
    name: "validate_workflow",
    title: "Check a workflow",
    description: "Check a workflow's design for problems, such as steps with nothing connected or no way to finish, before running it.",
    capability: "validation:read",
    effect: "read",
    inputSchema: obj({ systemId: str("The workflow id."), paths: { type: "boolean", description: "Add entry, exits, unreachable steps, cycles and review gaps." },
      pipe: str("Optional pipe ID to trace one structural route.") }, ["systemId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => new AgentToolService(tc.repositories).runTool(tc.ctx, await ownedSystem(tc, args.systemId), "get_validation_report",
      { paths: args.paths === true, pipe: typeof args.pipe === "string" ? args.pipe : undefined })
  },
  {
    name: "list_skills",
    title: "List skills",
    description: "Find agent procedures. With mode read, list accessible read steps. With mode task, require every declared tool. Filter by query. No arguments returns the original catalog. Load one with get_skill.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({
      mode:{type:"string",enum:["read","task"]},query:{type:"string",maxLength:80},
      offset:{type:"integer",minimum:0,maximum:10000},limit:{type:"integer",minimum:1,maximum:8}
    }),
    annotations: { readOnlyHint: true },
    handler: async (args, {ctx}) => {
      const all=listSkills();
      if(!Object.keys(args).length)
        return {skills:all.map((s)=>({name:s.name,description:s.description,triggers:s.triggers,tools:s.tools}))};
      const {mode="task",query="",offset=0,limit=5}=args;
      if(Object.keys(args).some(k=>!["mode","query","offset","limit"].includes(k))||
         !["task","read"].includes(mode)||typeof query!=="string"||query.length>80||
         !Number.isSafeInteger(offset)||offset<0||offset>10000||!Number.isSafeInteger(limit)||limit<1||limit>8)
        throw new RunError("bad_request","Use read or task, up to 80 query characters, an offset and a limit from 1 to 8.");
      const allowed=new Set(availableTools(ctx).map(t=>t.name));
      const needle=query.trim().toLowerCase().replace(/^pipes_/,"").replaceAll("-"," ");
      const items=all.flatMap(skill=>{
        if(![skill.name.replaceAll("-"," "),...skill.triggers,skill.description,...skill.tools]
          .some(text=>text.toLowerCase().includes(needle)))return [];
        const tools=skill.tools.filter(name=>mode==="task"||!WRITE_TOOLS.has(name));
        if(!tools.length||!tools.every(name=>allowed.has(name)))return [];
        return [{name:skill.name,tools,...(skill.tools.length>tools.length?{omitted:skill.tools.length-tools.length}:{})}];
      });
      return {mode,total:items.length,skills:items.slice(offset,offset+limit),...(items.length>offset+limit?{next:offset+limit}:{})};
    }
  },
  {
    name: "get_skill",
    title: "Get a skill",
    description: "Read one skill's full procedure: when to use it, the steps, the rules and how to tell it is done.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ name: str("The skill name from list_skills, such as walk-a-run.") }, ["name"]),
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const skill = getSkill(String(args.name ?? ""));
      if (!skill) throw new RunError("bad_request", `No skill named "${args.name}". Call list_skills for the names.`);
      return { name: skill.name, version: skill.version, description: skill.description, tools: skill.tools, capabilities: skill.capabilities, instructions: renderSkill(skill) };
    }
  },
  {
    name: "search_memory",
    title: "Search workflow memory",
    description: `Find facts learned on earlier runs: customer preferences, quirks of a tool, decisions already made. get_current_step already includes the facts that match the step; search when you need something else. Searches every scope you can see unless you name some. ${SCOPE_HELP} Facts that were replaced or forgotten are not returned.`,
    capability: "memory:read",
    effect: "read",
    inputSchema: obj({ systemId: str("The workflow id, to include its workflow memory."), query: str("What you want to know, in a few words. Omit for the newest facts."), scopes: { type: "array", items: { type: "string", enum: ["private", "team", "workflow"] }, description: "Which scopes to search. Default: all you can see." }, limit: { type: "integer", minimum: 1, maximum: 50, description: "Default 10." } }),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const systemId = args.systemId ? await ownedSystem(tc, args.systemId) : tc.ctx.systemScope ?? undefined;
      const facts = await tc.workflow.memory.search(tc.ctx, { systemId, scopes: scopeList(args.scopes), query: typeof args.query === "string" ? args.query : undefined, limit: typeof args.limit === "number" ? args.limit : undefined });
      return { facts: facts.map(publicFact) };
    }
  },
  {
    name: "remember",
    title: "Remember a fact",
    description: `Store one fact for later, outside of completing a step. One sentence, one thing, true beyond this run ("Acme wants invoices in EUR", not "I am on step 3"). Give related facts the same key so a newer one replaces the older one. Never store secrets; connections hold those. ${SCOPE_HELP}`,
    capability: "memory:write",
    effect: "write",
    inputSchema: obj({ scope: scopeArg("Where the fact goes. Default: workflow when systemId is given, otherwise team."), systemId: str("The workflow the fact belongs to, for workflow scope."), text: str("The fact, one sentence."), key: str("Optional. A short name for what the fact is about, such as acme-invoice-currency."), runId: str("Optional. The run that taught you this, for provenance.") }, ["text"]),
    handler: async (args, tc) => {
      const systemId = args.systemId ? await ownedSystem(tc, args.systemId) : undefined;
      const run = args.runId ? await ownedRun(tc, args.runId) : undefined;
      const scope = args.scope === "private" || args.scope === "team" || args.scope === "workflow" ? (args.scope as MemoryScope) : undefined;
      const result = await tc.workflow.memory.remember(tc.ctx, { scope, systemId, text: args.text, key: args.key, source: { type: tc.ctx.actorType === "agent" ? "agent" : "person", actorId: tc.ctx.actorId, runId: run?.id } });
      return { fact: publicFact(result.fact), duplicate: result.duplicate, replaced: result.replaced ? publicFact(result.replaced) : undefined };
    }
  },
  {
    name: "forget_memory",
    title: "Forget a fact",
    description: "Mark a fact as no longer true, with a reason. It stops appearing in steps and searches but stays in the memory history. To correct a fact, remember the new one with the same key instead. You can only forget facts you can see.",
    capability: "memory:write",
    effect: "destructive",
    inputSchema: obj({ factId: str("The fact id, from search_memory or get_current_step."), reason: str("Why it no longer holds.") }, ["factId"]),
    annotations: { destructiveHint: true, idempotentHint: true },
    handler: async (args, tc) => {
      const fact = await tc.workflow.memory.get(tc.ctx, String(args.factId ?? ""));
      if (!fact) throw new RunError("bad_request", "No fact with that id.");
      if (fact.systemId) scope(tc, fact.systemId);
      return { fact: publicFact(await tc.workflow.memory.forget(tc.ctx, fact.id, args.reason)) };
    }
  },
  {
    name: "add_comment",
    title: "Comment on a workflow",
    description: "Leave a comment on a workflow, optionally on one step, for the people who own it.",
    capability: "comments:write",
    effect: "write",
    inputSchema: obj({ systemId: str("The workflow id."), body: str("The comment."), nodeId: str("The step it is about.") }, ["systemId", "body"]),
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      await tc.services.comments.add(tc.ctx, { systemId, body: String(args.body), nodeId: args.nodeId });
      return { ok: true };
    }
  },
  {
    name: "list_loops",
    title: "List loops",
    description: "List the loops in this workspace: standing objectives, each pinned to a workflow version. Each shows its state (draft, active, paused, archived) and which version runs.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ systemId: str("Optional. Only the loops that run this workflow.") }),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const systemId = args.systemId ? await ownedSystem(tc, args.systemId) : undefined;
      const loops = await tc.workflow.loops.list(tc.ctx, { systemId });
      return { loops: loops.filter((l) => !tc.ctx.systemScope || l.systemId === tc.ctx.systemScope).map(loopSummary) };
    }
  },
  {
    name: "get_loop",
    title: "Get a loop",
    description: "Get a loop with every version: the objective, measures, triggers, autonomy and the workflow version each one pins. The active version is the one runs use.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ loopId: str("The loop id.") }, ["loopId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const loop = await ownedLoop(tc, args.loopId);
      return { ...loopSummary(loop), versions: await tc.workflow.loops.history(tc.ctx, loop.id) };
    }
  },
  {
    name: "measure_loop",
    title: "Measure a loop",
    description: "Inspect up to 150 recent runs by version or check one activation against its predecessor. Requires runs:read and systems:read.",
    capability: "runs:read",
    effect: "read",
    inputSchema: obj({ loopId: str("Loop ID."), versionId: str("Version only. Defaults to active or latest."),
      view: { type: "string", enum: ["version", "followUp", "triggers"], description: "Default version. Follow-up counts completed starts without a correction. Triggers breaks down the change by trigger." },
      activationId: str("For followUp or triggers. Defaults to the latest activation.") }, ["loopId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      if (tc.ctx.actorType !== "user" && (!hasCapability(tc.ctx.capabilities, "systems:read") || !hasCapability(tc.ctx.capabilities, "runs:read"))) throw new RunError("not_allowed", "This measure requires runs:read and systems:read.");
      const loop = await ownedLoop(tc, args.loopId);
      const view = args.view ?? "version";
      if (view === "followUp" || view === "triggers") {
        if (args.versionId !== undefined || (args.activationId !== undefined && (typeof args.activationId !== "string" || !args.activationId || args.activationId.length > 160))) {
          throw new RunError("bad_request", "Choose an activation ID, or omit it to inspect the last activation.");
        }
        const follow = await tc.workflow.loops.followUp(tc.ctx, loop.id, args.activationId);
        if (!follow) return { phase: "untracked" };
        if (view === "triggers") return { id: follow.change.id, phase: follow.phase, groups: follow.groups };
        return followUpSummary(follow);
      }
      if (view !== "version" || args.activationId !== undefined) throw new RunError("bad_request", "Choose followUp or triggers for an activation.");
      const { runs: _records, ...summary } = await tc.workflow.loops.measure(tc.ctx, loop.id, args.versionId ? String(args.versionId) : undefined);
      return summary;
    }
  },
  {
    name: "create_loop",
    title: "Create a loop",
    description: `Create a loop for a workflow, as a draft. ${LOOP_VERSION_HELP} A person with the Admin role activates it in Pipes; until then it never runs.`,
    capability: "systems:write",
    effect: "write",
    inputSchema: obj({ systemId: str("The workflow the loop runs."), name: str("A short name for the loop."), version: { type: "object", description: "The first version: objective, measures, triggers, autonomy, and optionally rails, skills and workflow.versionId." } }, ["systemId", "name", "version"]),
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      const { loop, version } = await tc.workflow.loops.create(tc.ctx, { systemId, name: String(args.name ?? ""), version: args.version });
      return { loop: loopSummary(loop), version };
    }
  },
  {
    name: "propose_loop_version",
    title: "Propose a loop version",
    description: `Propose a new version of a loop. ${LOOP_VERSION_HELP} The same content returns the version that already has it. A proposal never runs until a person with the Admin role activates it.`,
    capability: "systems:write",
    effect: "write",
    inputSchema: obj({ loopId: str("The loop id."), version: { type: "object", description: "The full version. The objective must be the loop's own: a different objective is a different loop." } }, ["loopId", "version"]),
    handler: async (args, tc) => {
      const loop = await ownedLoop(tc, args.loopId);
      const result = await tc.workflow.loops.publishVersion(tc.ctx, loop.id, args.version);
      return { loop: loopSummary(result.loop), version: result.version, created: result.created };
    }
  },
  {
    name: "start_loop_run",
    title: "Start a loop run",
    description: "Run the pinned workflow of an active loop. Returns its first step.",
    capability: "runs:write",
    effect: "write",
    inputSchema: obj({ loopId: str("Loop ID."), activationId: str("Expected activation. Rejects a stale start."), input: { description: "Optional run input." }, idempotencyKey: str("Unique start key. Reuse for an identical retry.") }, ["loopId"]),
    handler: async (args, tc) => {
      const loop = await ownedLoop(tc, args.loopId);
      const run = await tc.workflow.loops.startRun(tc.ctx, loop.id, { trigger: "mcp", expectedActivationId: args.activationId, input: args.input, idempotencyKey: args.idempotencyKey ? `mcp:${tc.ctx.actorId}:${args.idempotencyKey}` : undefined });
      return { ...await tc.workflow.currentStepWithConnections(tc.ctx, run.id, { withSecrets: hasCapability(tc.ctx.capabilities, "connections:secrets") }),
        activationId: run.loopActivationId, loopVersionId: run.loopVersionId };
    }
  },
  {
    name: "get_observed_map",
    title: "Get the observed map",
    description:
      "Compare a workflow's design with what its runs actually did: visits per step, how often each route was taken, steps and routes no run ever used, hops runs made with no route in the design, and records in other apps that link to the workflow on the Admetos Graph when Pipes can read it.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ systemId: str("The workflow id.") }, ["systemId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      return tc.workflow.observed.map(tc.ctx, systemId);
    }
  },
  {
    name: "replay_workflow_version",
    title: "Replay a workflow version",
    description:
      "Rehearse a version against recorded outcomes without performing any work. Use scope activation with a proposed loopVersionId for the last 32 admissions and paired exceptions. Otherwise compare general history.",
    capability: "systems:write",
    effect: "write",
    inputSchema: obj({ systemId: str("The workflow id."), loopVersionId: str("Candidate loop version."), versionId: str("Workflow version ID."), scope: { type: "string", enum: ["activation"], description: "Check the exact activation." } }, ["systemId"]),
    handler: async (args, tc) => {
      const systemId = await ownedSystem(tc, args.systemId);
      const { replay, created } = await tc.workflow.observed.replay(tc.ctx, systemId, { scope: args.scope, loopVersionId: args.loopVersionId ? String(args.loopVersionId) : undefined, versionId: args.versionId ? String(args.versionId) : undefined });
      return { replay: summarizeReplay(replay), created };
    }
  },
  {
    name: "get_replay",
    title: "Get a replay",
    description: "Get one replay: both versions' results run by run, the comparison, the verification gate's grade or why it is ungraded, and whether the version may release on it.",
    capability: "systems:read",
    effect: "read",
    inputSchema: obj({ replayId: str("The replay id, from replay_workflow_version.") }, ["replayId"]),
    annotations: { readOnlyHint: true },
    handler: async (args, tc) => {
      const replay = await tc.workflow.observed.getReplay(tc.ctx, String(args.replayId ?? ""));
      scope(tc, replay.systemId);
      const { admissions: _reviewedKeys, ...view } = replay;
      return view;
    }
  },
  ...MODEL_TOOLS,
  ...CLOUD_TOOLS,
  ...STUDIO_TOOLS
];

/** Tools that change something, metered against a token's write limit. */
export const WRITE_TOOLS: ReadonlySet<string> = new Set(MCP_TOOLS.filter((t) => t.effect !== "read").map((t) => t.name));

export function toolDescriptors() {
  return MCP_TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
}

const workspaceOnly = new Set([...CLOUD_TOOLS, ...STUDIO_TOOLS].map((t) => t.name));

/** Only public discovery metadata goes to the access planner. Do not
 * serialize tool handlers or fetch workspace data to estimate exposure. */
export function accessCatalog():ToolAccess[] {
  const encoder=new TextEncoder();
  return toolDescriptors().map((descriptor,i)=>{
    const {name,capability,effect}=MCP_TOOLS[i];
    return {name,capability,effect,workspace:workspaceOnly.has(name),bytes:encoder.encode(JSON.stringify(descriptor)).length};
  });
}

/** Optional discovery hints reduce tool tokens. They never grant a capability. */
export function availableTools(ctx: AppContext, profile?: string | null) {
  return toolDescriptors().filter(({ name }, index) =>
    (!ctx.mcpTools || ctx.mcpTools.includes(name)) && inProfile(name,profile) && (!ctx.systemScope || !workspaceOnly.has(name)) &&
    (ctx.actorType === "user" || requirements(MCP_TOOLS[index]).every(cap=>hasCapability(ctx.capabilities,cap))));
}
