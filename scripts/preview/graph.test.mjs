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
  // Opening one analysis should not transfer the other studios, the
  // agent directory or a compiler used only by the project builder.
  const owns = suffix => {
    const matches = [...files.values()].filter(chunk =>
      chunk.moduleIds.some(id => id.replaceAll("\\", "/").endsWith(suffix)));
    assert.equal(matches.length, 1, "Missing or repeated module " + suffix);
    const [match] = matches;
    assert.ok(!pending.has(match.fileName), "Eager dependency " + suffix);
    return match.fileName;
  };
  const panels = ["build", "timing", "placement", "states", "budget", "experiment", "reliability",
    "continuous/view", "choice/view", "sizing/view", "invariance/view", "stability/view", "sweep/view"]
    .map(name => owns("/src/components/studio/" + name + ".tsx"));
  const deferred = [owns("\0preview-data"), owns("/src/domain/cloud/signals/compile.ts"),
    owns("/src/domain/cloud/timed/compile.ts")];
  assert.equal(new Set(panels).size, panels.length, "Independent panels were grouped together");
  for (const name of panels) {
    const opening = new Set([name]);
    for (const file of opening) {
      for (const child of files.get(file).imports) opening.add(child);
    }
    for (const other of [...panels, ...deferred]) {
      if (other !== name) assert.ok(!opening.has(other), name + " also opens " + other);
    }
  }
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
