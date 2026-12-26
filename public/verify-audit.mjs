#!/usr/bin/env node
// Verify a Fabric1 audit download with an independently pinned Ed25519 public
// key. This tool uses Node built-ins only. It reads no server configuration.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const check = (allowed, message) => {
  if (!allowed) throw new Error(message);
};

export function verifyAudit(input, pem, workspaceId) {
  check(typeof input === "string" && input.length < 12_000_000, "Unexpected file size.");
  const segments = input.trim().split(".");
  check(segments.length === 3 && segments[0].length <= 2048 && segments[2].length === 86, "Invalid compact signature.");
  const [header, body, signature] = segments.map((part) => {
    const bytes = Buffer.from(part, "base64url");
    check(bytes.length && bytes.toString("base64url") === part, "Invalid compact encoding.");
    return bytes;
  });
  check(pem.startsWith("-----BEGIN PUBLIC KEY-----"), "Supply a pinned public key in PEM format.");
  const key = createPublicKey(pem);
  check(key.asymmetricKeyType === "ed25519", "Expected an Ed25519 public key.");
  const fingerprint = createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex");
  const signed = Buffer.from(segments[0] + "." + segments[1], "ascii");
  check(verify(null, signed, key, signature), "Signature did not verify with this public key.");
  const h = JSON.parse(header.toString());
  check(h.alg === "EdDSA" && h.typ === "fabric1-audit+jws" && h.kid === fingerprint &&
    Object.keys(h).length === 3, "Unexpected signing scope or fingerprint.");
  const data = JSON.parse(body.toString());
  check(data.format === "fabric1.audit.v1" && workspaceId && data.workspaceId === workspaceId, "Wrong workspace or file format.");
  check(Array.isArray(data.events) && data.count <= 10000 && data.events.length === data.count, "Unexpected event count.");
  const since = data.filters?.since ? Date.parse(data.filters.since) : -Infinity;
  const until = Date.parse(data.filters?.until);
  check(until <= Date.parse(data.cutoff) && since <= until, "Unexpected time window.");
  const ids = new Set();
  for (const row of data.events) {
    const at = Date.parse(row.at);
    check(row.id && !ids.has(row.id) && at >= since && at <= until, "Repeated event or date outside the requested range.");
    ids.add(row.id);
  }
  return data;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, key, workspace, destination] = process.argv.slice(2);
  try {
    check(file && key && workspace && process.argv.length <= 6,
      "Usage: node verify-audit.mjs <file.jws> <trusted.pem> <workspace-id> [output.json]");
    check(statSync(file).size < 12_000_000 && statSync(key).size < 4096, "Unexpected input size.");
    const data = verifyAudit(readFileSync(file, "utf8"), readFileSync(key, "utf8"), workspace);
    if (destination) writeFileSync(destination, JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    console.log(JSON.stringify({ verified: true, workspaceId: data.workspaceId, request: data.request,
      count: data.count, filters: data.filters, cutoff: data.cutoff }));
  } catch (error) {
    console.error(error instanceof SyntaxError ? "Invalid audit document." : error.message);
    process.exitCode = 1;
  }
}
