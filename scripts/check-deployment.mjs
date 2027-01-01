#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createJiti } from "jiti";
import { isDeepStrictEqual } from "node:util";

const args = new Set(process.argv.slice(2));
const known = ["--access", "--organization", "--public", "--json", "--help"];
const targets = ["--access", "--organization", "--public"].filter((k) => args.has(k));
if (args.has("--help") || targets.length > 1 || [...args].some((arg) => !known.includes(arg))) {
  console.log("Usage  npm run -s check:deployment -- [--access | --organization | --public] [--json]");
  console.log("Default checks organization settings in the current process. Public mode sends three anonymous GETs to the official domains. Nothing is written.");
  process.exit(args.has("--help") ? 0 : 2);
}
const target = (targets[0] ?? "--organization").slice(2);
const jiti = createJiti(import.meta.url, { fsCache: false });
const { configuration } = await jiti.import("../src/lib/admin/configuration.ts");

function localReport() {
  const selected = configuration(process.env);
  const ok = target === "organization" ? selected.organizationConfigured : selected.accessConfigured;
  return { target, ok, ...selected, scope: "Server settings only. Check provider access, delivery and an isolated canary separately." };
}

// Compare against the checked-out manifest. Do not send any environment values,
// credentials, cookies, request bodies or query strings, even with local settings.
async function publicReport() {
  const expected = JSON.parse(readFileSync(new URL("../public/.well-known/admetos-app.json", import.meta.url), "utf8"));
  const app = "https://fabric1.si";
  const issuer = "https://admetos.si";
  const get = async (url) => {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "cache-control": "no-cache" }, credentials: "omit",
        redirect: "error", signal: AbortSignal.timeout(9000)
      });
      if (!response.ok || !response.body) return null;
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 262144) return null;
        chunks.push(chunk);
      }
      return JSON.parse(Buffer.concat(chunks).toString());
    } catch { return null; }
  };
  const [discovery, actual, health] = await Promise.all([
    get(issuer + "/.well-known/openid-configuration"), get(app + "/.well-known/admetos-app.json"), get(app + "/api/health")
  ]);
  const {observe}=await jiti.import("../src/domain/product/contracts/evidence.ts");
  const rows = [];
  function compare(key, name, record, ok, note) {
    rows.push({ key, name, status: !record ? "unavailable" : ok ? "matched" : "different", note });
  }
  const toolCount = Array.isArray(actual?.mcp?.tools) ? actual.mcp.tools.length : 0;
  compare("issuer", "Accounts discovery", discovery,
    discovery?.issuer === issuer && ["authorization_endpoint", "token_endpoint", "jwks_uri", "end_session_endpoint"]
      .every((k) => typeof discovery[k] === "string" && discovery[k].startsWith(issuer + "/")),
    "Issuer, sign-in, exchange, public keys and sign-out endpoints.");
  compare("auth", "Fabric1 sign-in", health, health?.ok === true && health?.service === "pipes" &&
    health?.mode === "integration" && health?.providers?.admetos === true && health?.providers?.convex === true,
    "Public status must report integration mode, Admetos and Convex.");
  compare("registration", "Client registration", actual, actual?.id === "pipes" && isDeepStrictEqual(actual?.auth, expected.auth),
    actual && Array.isArray(actual.auth?.scopes) && !actual.auth.scopes.includes("connections:read")
      ? "The public registration lacks connections:read. Recheck the installed product grant after rollout."
      : "Declared identity, callbacks, scopes and agent permissions.");
  compare("events", "Event contract", actual, isDeepStrictEqual(actual?.events, expected.events),
    "Declared subscriptions and publications in this revision.");
  compare("objects","Object declarations",actual,isDeepStrictEqual(actual?.objects,expected.objects),
    "Object types, data classes and workspace links.");
  compare("tools", "MCP contract", actual, isDeepStrictEqual(actual?.mcp, expected.mcp),
    "The public manifest lists " + toolCount + " tools. This revision lists " + expected.mcp.tools.length + ".");
  // Include a bounded comparison for the product map. Never retain the
  // observed provider values, including unexpected identifiers and URLs.
  let installation;
  if(actual){
    try{
      installation=await observe(actual,{at:Date.now(),source:"public",
        accounts:rows[0].status,service:rows[1].status});
      const identity=installation.sections.find(row=>row.key==="product");
      compare("identity","Product declarations",actual,!identity.changed.length,
        "Product identity and endpoint declarations.");
    }catch{
      compare("identity","Product declarations",actual,false,"Could not compare this manifest.");
    }
  }else compare("identity","Product declarations",actual,false,"The public registration was unavailable.");
  return {
    installation,version: 1, target, ok: rows.every((row) => row.status === "matched"), rows,
    scope: "Public declarations only. Run an authenticated sign-in, a scoped MCP read and event delivery before rollout."
  };
}

const report = target === "public" ? await publicReport() : localReport();
if (args.has("--json")) console.log(JSON.stringify(report));
else {
  for (const row of report.rows) console.log(row.status.padEnd(13) + row.name.padEnd(23) + row.note);
  console.log(report.scope);
}
process.exitCode = report.ok ? 0 : 1;
