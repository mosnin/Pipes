// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { analyze } from "@/domain/studio/evaluate";
import { evidence } from "@/domain/studio/evidence";
import { example } from "@/domain/studio/examples";
import { materialize, study } from "@/domain/studio/study";
import { releaseId } from "@/domain/studio/release";

describe("Controlled studies", () => {
  it("keeps an attractive controller change unconfirmed when it fails under load", async () => {
    const a = assemble(example("drive"));
    const response = { link: "e1", times: [.15, .3, .5, .7] };
    const s = study(a, { response, validation: [{ "shaft.load": 3 }, { "shaft.load": 4 }] });
    expect(s.improved).toBe(true);
    expect(s.candidates[s.selected].response?.time).toBe(.3);
    expect(s.trials.some((v) => v.candidate === s.selected && v.phase === "validation" && v.breaches.length > 0)).toBe(true);
    expect(s.confirmed).toBe(false);
    expect(assemble(materialize(a, s.candidates[s.selected])).scopes.size).toBe(a.scopes.size + 1);
    expect(s.trials.some((r) => r.phase === "finer")).toBe(true);
    const exportData = await evidence(a, analyze(a), s);
    expect(exportData.models[0].revision).toBe(await releaseId(a.book));
    expect(exportData.cases).toHaveLength(s.trials.length);
    expect(exportData.cases.some((c) => !c.ok)).toBe(true);
    expect(JSON.stringify(exportData)).not.toMatch(/shaft|armature|motor|drivetrain|controller|[A-Za-z]+\.load/i);
  });
  it("changes one reservation, tests new work and records held-out and half-step evidence", async () => {
    const a = assemble(example("research"));
    const spec = { axes: [{ path: "data.capacity", values: [6,7,8] }] };
    const s = study(a, { ...spec, validation: [{ "lab.base": 12 }] });
    expect(s.candidates[s.selected].settings).toEqual({ "data.capacity": 7 });
    expect(s.confirmed).toBe(true);
    expect(s.trials[0].reserves[0].peak).toBe(15);
    expect(s.trials.find((v) => v.candidate === s.selected)?.reserves[0].peak).toBe(14);
    expect(s.trials.every((v) => v.samples > 0)).toBe(true);
    expect(s.largestDrift).toBeLessThan(.01);
    const designOnly = study(a, spec);
    expect(designOnly.confirmed).toBe(false);
    expect(s.selected).toBe(designOnly.selected);
    const packet = await evidence(a, analyze(a), s);
    expect(packet.models[s.selected].revision).toBe(await releaseId(materialize(a, s.candidates[s.selected])));
    expect(packet.kernel).toMatch(/^[a-f0-9]{64}$/);
    expect(packet.checks).toHaveLength(a.goals.length);
  });
  it("refuses duplicate conditions, unseen parameters, contaminated axes and oversized studies", () => {
    const a = assemble(example("research"));
    expect(() => study(a, { validation: [{ "lab.base": a.controls.get("lab.base")! }] })).toThrow(/distinct/);
    expect(() => study(a, { axes: [{ path: "unknown", values: [1] }] })).toThrow(/adjustable/);
    expect(() => study(a, { axes: [{ path: "lab.base", values: [1] }], validation: [{ "lab.base": 2 }] })).toThrow(/both/);
    const values = Array.from({length: 20}, (_, i) => i + 1);
    expect(() => study(a, { axes: [{ path: "lab.base", values }, { path: "data.capacity", values }] })).toThrow();
  });
});
