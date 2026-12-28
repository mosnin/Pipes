// Run after npm run build. This measures one Node process loading a compiled
// Next route, not network latency, identity verification or a workspace call.
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

async function measure() {
  const root = resolve(".next/server");
  const load = createRequire(import.meta.url);
  const start = performance.now();
  const cpu = process.cpuUsage();
  const { userland } = load(join(root, "app/api/mcp/route.js")).routeModule;
  const loaded = performance.now();
  const first = await userland.POST(new Request("https://local.invalid/api/mcp", {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}"
  }));
  const end = performance.now();
  const cost = process.cpuUsage(cpu);
  if (first.status !== 401 || (await first.json()).error?.code !== -32001)
    throw new Error("Expected the MCP credential refusal.");
  const files = Object.keys(load.cache).filter(file => file.startsWith(root + sep) && file.endsWith(".js"));
  if (!files.length) throw new Error("Expected the compiled Next server in this directory.");
  return {
    compiledFiles: files.length,
    compiledBytes: files.reduce((sum, file) => sum + statSync(file).size, 0),
    loadMs: loaded - start,
    firstResponseMs: end - start,
    cpuMs: (cost.user + cost.system) / 1000
  };
}

const script = fileURLToPath(import.meta.url);
if (process.argv[2] === "--sample") {
  console.log(JSON.stringify(await measure()));
} else {
  const runs = Number(process.argv[2] ?? 7);
  if (!Number.isSafeInteger(runs) || runs < 1 || runs > 30) throw new Error("Use 1 to 30 processes.");
  const rows = [];
  for (let i = 0; i < runs; i++) {
    const sample = spawnSync(process.execPath, [script, "--sample"], {
      encoding: "utf8", timeout: 30000,
      env: { PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" }
    });
    if (sample.status !== 0) throw new Error("Build this checkout before measuring MCP startup.");
    rows.push(JSON.parse(sample.stdout));
  }
  const median = values => {
    const sorted = values.sort((a,b) => a - b);
    return (sorted[Math.floor((runs - 1) / 2)] + sorted[Math.floor(runs / 2)]) / 2;
  };
  console.log(JSON.stringify({
    node: process.version, runs, status: 401,
    median: Object.fromEntries(Object.keys(rows[0]).map(key => [key, median(rows.map(row => row[key]))])),
    rows
  }));
}
