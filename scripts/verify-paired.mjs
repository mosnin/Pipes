// Offline interoperability check. Load only the three pure evaluation modules
// at the reviewed revision, with no database, external requests or credentials.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const revision = "c26504cf6fb75df37db8e02bf52ec183a154f9e3";
const source = resolve(process.env.POGGLE_CHECKOUT || "../poggle");
const get = createJiti(import.meta.url, { alias: {
  "@": resolve("src"), "server-only": resolve("tests/unit/stubs/server-only.ts")
} });
const { pairedOutputs, practiceResult } = get("@/domain/observed/practice");
const { poggleGrader } = get("@/lib/poggle");
const suite = JSON.parse(readFileSync(resolve("connectors/poggle/activation-suite.json"), "utf8"));
const cache = resolve("node_modules/.cache");
mkdirSync(cache, { recursive: true });
const tmp = mkdtempSync(resolve(cache, "paired-"));
try {
  for (const filename of ["graders.ts", "verdict.ts", "model_grader.ts"]) {
    const content = execFileSync("git", ["-C", source, "show", revision + ":src/lib/evals/" + filename]);
    writeFileSync(resolve(tmp, filename), content);
  }
  const { runSuite, OPERATE_VERDICT } = get(resolve(tmp, "verdict.ts"));
  const { parseGrader } = get(resolve(tmp, "graders.ts"));
  const cases = suite.cases.map((c) => {
    const result = parseGrader(c.grader, c.expected);
    assert.ok(result.ok);
    return { key: c.key, input: null, must: c.must, grader: result.grader };
  });
  const answers = { pass: 0, hold: 0, fail: 0 };
  const subject = "urn:admetos:pipes:simulation:offline";
  async function verify(_url, init) {
    const request = JSON.parse(init.body);
    assert.equal(request.suite, suite.slug);
    assert.equal(request.urn, subject);
    const { summary } = await runSuite({ cases, given: { outputs: request.outputs }, threshold: suite.pass_threshold });
    answers[summary.verdict]++;
    return Response.json({ data: { run_id: "offline", suite: { slug: suite.slug }, subject,
      gate_verdict: OPERATE_VERDICT[summary.verdict], verdict: summary.verdict, pass_rate: summary.passRate } });
  }
  const grader = poggleGrader({ url: "https://poggle.invalid", suite: suite.slug, token: "offline" }, verify);
  let comparisons = 0;
  for (const verdict of ["improved", "regressed", "unchanged"]) {
    for (let mask = 0; mask < 512; mask++) {
      // Exhaust the seven checks and two disclosed attributes (a recovery and a
      // cancellation). These are policy combinations, not measured histories.
      const bit = (i) => (mask >> i) & 1;
      const flags = { paired: 12, lost: bit(0), stuck: bit(1), drift: bit(2), corrected: bit(3),
        increasedCost: bit(4), recovered: bit(7), example: null };
      const window = { open: bit(5), canceled: bit(8), more: false, admissions: { refId: "a", keys: Array(12 + bit(5) + bit(8)) } };
      const changed = Boolean(bit(6));
      const outputs = { verdict, ...pairedOutputs(flags, window, changed) };
      const reply = await grader.grade({ subject, outputs });
      assert.equal(reply.state, "graded");
      const local = practiceResult(window, flags, { verdict }, { state: "ungraded", reason: "local" }, false, changed);
      const expected = verdict === "improved" && !(mask & 127);
      assert.equal(!local.holds.length, expected);
      assert.equal(reply.verdict, expected ? "pass" : "fail");
      comparisons++;
    }
  }
  const incomplete = await grader.grade({ subject, outputs: { paired_runs: 4, verdict: "improved" } });
  assert.equal(incomplete.verdict, "hold");
  assert.deepEqual(answers, { pass: 4, hold: 1, fail: 1532 });
  console.log(JSON.stringify({ format: "fabric1.paired-suite.v1", revision, suite: suite.slug, checks: cases.length,
    comparisons, missingEvidence: 1, answers, disagreements: 0 }, null, 2));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
