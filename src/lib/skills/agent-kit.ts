import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { strToU8 } from "fflate";
import manifest from "../../../public/.well-known/admetos-app.json";
import { assignmentBook } from "./assignments";
import { toolDescriptors, toolFamilies } from "@/lib/mcp/tools";
import profiles from "@/lib/mcp/profiles.json";
import claude from "../../../integrations/fabric1/.claude-plugin/plugin.json";
import codex from "../../../integrations/fabric1/.codex-plugin/plugin.json";
import connection from "../../../integrations/fabric1/.mcp.json";

const json = (data: unknown) => strToU8(JSON.stringify(data, null, 2) + "\n");

/** Explicit allowlist. Never zip a checkout, configuration environment or workspace. */
export function agentKit(skills: Record<string, Uint8Array>): Record<string, Uint8Array> {
  return {
    "fabric1/.codex-plugin/plugin.json": json(codex),
    "fabric1/.claude-plugin/plugin.json": json(claude),
    "fabric1/.mcp.json": json(connection),
    "fabric1/assignment.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/assignment.mjs")),
    "fabric1/fleet.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/fleet.mjs")),
    "fabric1/watch.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/watch.mjs")),
    "fabric1/repairs.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/repairs.mjs")),
    "fabric1/clocks.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/clocks.mjs")),
    "fabric1/work-mix.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/work-mix.mjs")),
    "fabric1/repair-metrics.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/repair-metrics.mjs")),
    "fabric1/outages.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/outages.mjs")),
    "fabric1/observations.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/observations.mjs")),
    "fabric1/signals.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/signals.mjs")),
    "fabric1/metrics.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/metrics.mjs")),
    "fabric1/batch.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/batch.mjs")),
    "fabric1/study.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/study.mjs")),
    "fabric1/client.mjs": readFileSync(path.join(process.cwd(), "integrations/fabric1/client.mjs")),
    "fabric1/README.md": readFileSync(path.join(process.cwd(), "integrations/fabric1/README.md")),
    "fabric1/catalog.json": json({ profiles, tools: manifest.mcp.tools, assignments: assignmentBook(), descriptors: toolDescriptors(), families: toolFamilies() }),
    ...Object.fromEntries(Object.entries(skills).map(([file, data]) => ["fabric1/skills/" + file, data]))
  };
}
