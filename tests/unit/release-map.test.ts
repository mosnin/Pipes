// @vitest-environment node
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { platformIndex } from "@/domain/product/map";
import current from "../../docs/product/current.json";
import evidence from "../../docs/product/review/verification.json";
import release from "../../docs/product/review/2027-01-01-systems/release.json";
import audit from "../../docs/product/blueprint-audit.json";

const read = (name: string) => readFileSync("docs/product/" + name, "utf8");
const sum = (files: Record<string, number>) => Object.values(files).reduce((a, b) => a + b, 0);

it("binds the reviewed source, evidence, product and challenge record to the same release", () => {
  expect(release.source).toMatch(/^[a-f0-9]{40}$/);
  expect(current.source).toBe(release.source);
  expect(evidence.source).toBe(current.source);
  expect(evidence.date).toBe(current.review);
  expect(release.blueprint).toEqual(current.blueprint);
  expect(audit.blueprint.revision).toBe(release.blueprint.revision);
  expect(audit.misses).toEqual([]);
  expect(audit.external_action_authorized).toBe(false);
  expect(evidence.organizationAuthorized).toBe(false);
  const { initialFailures, recheckedInFull, files } = evidence.connected;
  expect(Object.keys(initialFailures).sort()).toEqual(Object.keys(recheckedInFull).sort());
  for (const [suite, failed] of Object.entries(initialFailures)) {
    const key = suite as keyof typeof initialFailures;
    expect(Number.isSafeInteger(failed)).toBe(true);
    expect(failed).toBeGreaterThan(0);
    expect(failed).toBeLessThanOrEqual(files[key]);
    expect(recheckedInFull[key]).toBe(files[key]);
  }
  expect(release.organization.status).toBe("hold");
  expect(Object.keys(release.digests)).toEqual(expect.arrayContaining(Object.values(release.artifacts)));
  for (const [path, digest] of Object.entries(release.digests)) {
    expect(path).toMatch(/^[A-Za-z0-9/-]+\.(md|json)$/);
    expect(createHash("sha256").update(read(path)).digest("hex"), path).toBe(digest);
  }
});

it("assigns each Chromium suite to a single environment and includes all three samples", () => {
  const {browsers,signed,development}=evidence;
  expect(browsers.targets).toEqual(["build","staged","public"]);
  expect(Object.keys(browsers.rechecks).sort()).toEqual([...browsers.targets].sort());
  type Repeat = { initialFailures: number; recheckedInFull: number };
  for (const retries of Object.values<Record<string, Repeat>>(browsers.rechecks)) {
    for (const [name, result] of Object.entries(retries)) {
      expect(Number.isSafeInteger(result.initialFailures)).toBe(true);
      expect(result.initialFailures).toBeGreaterThan(0);
      expect(result.initialFailures).toBeLessThanOrEqual(result.recheckedInFull);
      expect(browsers.files[name as keyof typeof browsers.files]).toBe(result.recheckedInFull);
    }
  }
  expect(sum(browsers.files)).toBe(browsers.passedPerTarget);
  expect(sum(signed.files)).toBe(signed.passed);
  expect(sum(development.files)).toBe(development.passed);
  expect(signed.files["tests/e2e/merge-access.spec.ts"]).toBe(1);
  expect(signed.files["tests/e2e/audit-export.spec.ts"]).toBeGreaterThan(0);
  const groups = [browsers.files,signed.files,development.files];
  const paths = groups.flatMap(g=>Object.keys(g));
  expect(new Set(paths).size).toBe(paths.length);
  expect(paths).toHaveLength(128);
  for (const group of groups) for (const [file,count] of Object.entries(group)) {
    expect(file).toMatch(/^tests\/e2e\/[a-zA-Z0-9-]+\.spec\.ts$/);
    expect(count).toBeGreaterThan(0);
    expect(Number.isInteger(count)).toBe(true);
  }
  if (process.env.FABRIC1_RELEASE_CANDIDATE === "1") {
    expect(paths.sort()).toEqual(readdirSync("tests/e2e").filter(f=>f.endsWith(".spec.ts")).map(f=>"tests/e2e/"+f).sort());
  }
});

it("links every area to a primary source, focused check, decision and interruption path", () => {
  const flows = JSON.parse(read(release.artifacts.blueprint)).current.flows;
  const product = JSON.parse(read(release.artifacts.product));
  const cases: Record<string, number> = evidence.connected.files;
  const examined = new Set<string>();
  const prefix = "https://github.com/mosnin/Pipes/blob/" + current.source + "/";
  function file(url: string) {
    expect(url.startsWith(prefix), url).toBe(true);
    const path = url.slice(prefix.length);
    expect(path.includes("..")).toBe(false);
    if (process.env.FABRIC1_RELEASE_CANDIDATE === "1") expect(existsSync(path), path).toBe(true);
    return path;
  }
  expect(product.revision).toBe(current.source);
  expect(Object.keys(product.map)).toHaveLength(current.blueprint.nodes);
  expect(Object.keys(flows)).toHaveLength(current.blueprint.journeys);
  expect(sum(cases)).toBe(evidence.connected.passed);
  expect(sum(evidence.browsers.files)).toBe(evidence.browsers.passedPerTarget);
  for (const c of current.catalog) {
    file(c.implementation);
    expect(product.map[c.component]).toMatchObject({ acceptance: c.acceptance, failure: c.stop, owner: c.owner });
    expect(product.evidence[c.component].verified).toMatchObject({ commit: current.source, report: release.artifacts.evidence });
    expect(product.evidence[c.component].live).toBeUndefined();
    expect(c.journeys.length).toBeGreaterThan(0);
    for (const name of c.journeys) {
      expect(flows[name].steps).toContain(c.component);
      expect(flows[name].stop).toBeTruthy();
      expect(flows[name].resume).toBeTruthy();
    }
    expect(c.checksPassed).toBeGreaterThan(0);
    expect(c.checks.map(file).reduce((n, path) => n + cases[path], 0)).toBe(c.checksPassed);
    examined.add(c.id);
  }
  expect([...examined]).toHaveLength(current.areas);
  expect(current.catalog).toHaveLength(current.areas);
  expect(new Set(current.catalog.flatMap(a => a.skills)).size).toBe(current.skills);
  expect(new Set(current.catalog.flatMap(a => a.tools)).size).toBe(current.tools);
  // The engineering branch may advance independently between public releases.
  if (process.env.FABRIC1_RELEASE_CANDIDATE === "1") {
    const now = platformIndex();
    expect(now.capabilities).toHaveLength(current.areas);
    for (const a of now.capabilities) expect(current.catalog.find(c => c.id === a.id)).toMatchObject(a);
  }
});

it("distinguishes supplemental regression assignments from direct source citations", () => {
  const review = JSON.parse(read(release.artifacts.changes));
  expect(review.head).toBe(release.source);
  expect(review.withoutOutcome).toEqual([]);
  expect(Object.keys(review.paths)).toHaveLength(review.files);
  expect(Object.keys(review.directCitations)).toHaveLength(review.direct);
  expect(review.direct + review.supplemental).toBe(review.files);
  for (const path of Object.keys(review.paths)) {
    const [, ...tags] = review.paths[path];
    if (!review.directCitations[path]) expect(tags.length, path).toBeGreaterThan(0);
    for (const tag of tags) expect(review.controls[tag].journeys.length).toBeGreaterThan(0);
  }
});
