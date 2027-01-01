#!/usr/bin/env node
import { createJiti } from "jiti";
const args = process.argv.slice(2);
if (args.length !== 1 || args[0] !== "--rollback") {
  console.log("Usage: node scripts/check-graph.mjs --rollback");
  console.log("Tests the configured Aura database with disposable records in an explicit transaction. Always requests rollback.");
  process.exit(args.length === 1 && args[0] === "--help" ? 0 : 2);
}
const jiti = createJiti(import.meta.url, { fsCache: false });
const { checkGraph } = await jiti.import("../src/lib/cloud/graph-check.ts");
const result = await checkGraph(process.env);
console.log(JSON.stringify(result));
if (!result.ok) process.exitCode = 1;
