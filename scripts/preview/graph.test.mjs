import { strict as assert } from "node:assert";
import { test } from "node:test";
import { scripts } from "./bundle.mjs";

test("all panels and workers resolve inside the standalone browser build", async () => {
  // The shared-work validator knows these environment variable names. Check
  // the values with a canary, and avoid printing generated code on failure.
  const keys = ["NEO4J_PASSWORD", "PIPES_CONVEX_SERVER_KEY", "ADMETOS_SESSION_SECRET", "OPENAI_API_KEY"];
  const original = keys.map(key => process.env[key]);
  const canary = "exampleprivate" + crypto.randomUUID().replaceAll("-", "");
  for (const key of keys) process.env[key] = canary;
  const { entry, preload, files, workers } = await scripts().finally(() => {
    keys.forEach((key, i) => {
      if (original[i] === undefined) delete process.env[key];
      else process.env[key] = original[i];
    });
  });
  const pending = new Set([entry]);
  for (const name of pending) {
    const chunk = files.get(name);
    assert.ok(chunk, name);
    for (const child of chunk.imports) pending.add(child);
  }
  assert.deepEqual(new Set([entry, ...preload]), pending);
  assert.ok(preload.length > 0);
  assert.ok(workers.length > 0);
  for (const worker of workers) {
    const chunk = [...files.values()].find(item => item.facadeModuleId === worker);
    assert.ok(chunk);
    assert.equal(pending.has(chunk.fileName), false);
    pending.add(chunk.fileName);
  }
  for (const name of pending) {
    const chunk = files.get(name);
    for (const child of [...chunk.imports, ...chunk.dynamicImports]) pending.add(child);
    assert.equal(chunk.code.includes(canary), false, "Private canary reached " + name);
    const forbidden = /(?:PIPES_CONVEX_SERVER_KEY|NEO4J_PASSWORD|ADMETOS_SESSION_SECRET)\s*=|process\.env\.|import\.meta\.ROLLUP_FILE_URL_/;
    assert.equal(forbidden.test(chunk.code), false, "Unresolved or unsafe reference in " + name);
  }
  assert.deepEqual(new Set(files.keys()), pending);
});
