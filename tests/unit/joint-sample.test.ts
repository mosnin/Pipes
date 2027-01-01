// @vitest-environment node
import { spawnSync } from "node:child_process";
import { describe, it, expect } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { extract, nest } from "@/domain/studio/composition";
import { regionalService } from "@/domain/studio/examples/regional-service";
import { adaptiveCooling } from "@/domain/studio/examples/heat-loop";
import { book, component, constant, read } from "@/domain/studio/examples/helpers";
import { inherited } from "@/domain/studio/invariance/declarations";
import { decimal } from "@/domain/studio/invariance/fraction";
import { agreements } from "@/domain/studio/joint/model";
import { compare } from "@/domain/studio/joint/replay";
import { certificate, pin, propose, restore } from "@/domain/studio/joint/record";
import { study, projection, commands, separation } from "@/domain/studio/joint/study";

const original = () => assemble(regionalService());
const design = () => regionalService().definitions[0].joint!;
const pair = ["east.queue.local", "west.queue.local"] as const;
const command = { [pair[0]]: 6.04, [pair[1]]: 6.96, remote: 13.8, mobile: 3.8 };
const check = (source: unknown) => spawnSync("python3", ["-B","scripts/verify-joint.py"], {
  input: JSON.stringify(source), encoding: "utf8"
});

describe("joint controls in nested continuous systems", () => {
  it("reconciles every local contract with the shared reserve and prices independent control errors", () => {
    const a = original(), s = study(a);
    expect(() => inherited(a)).toThrow("Joint controls");
    expect(s.problem.rows).toHaveLength(30);
    expect(s.start.failures.map(i => s.problem.rows[i].id)).toEqual([
      "rate/east.queue.waiting/upper/2","rate/west.queue.waiting/upper/2"]);
    expect(s.problem.rows.filter(r => r.kind === "output")).toHaveLength(4);
    expect(s.problem.rows.filter(r => r.kind === "step")).toHaveLength(6);
    expect(s.best?.cost).toEqual(decimal(97.04));
    expect(s.best?.binding).toHaveLength(4);
    expect(commands(s)?.settings).toEqual(command);
    const poly = projection(s,pair);
    expect(poly.ring).toHaveLength(10);
    expect(poly.ring[0].allocation).toEqual(s.best?.values);
    expect(s.answer.dual).toHaveLength(4);
    expect(s.external_action_authorized).toBe(false);
  });

  it("holds a subset of the commands fixed while the other sites adjust", () => {
    const a = original();
    const pinned = study(a, undefined, { [pair[0]]: 9, [pair[1]]: 9 });
    expect(pinned.start.failures).toHaveLength(2);
    expect(pinned.best?.cost.cmp(decimal(97.04))).toBe(1);
    expect(projection(pinned,pair).ring).toHaveLength(1);
    expect(study(a, undefined, { remote: 4, mobile: 4, [pair[0]]: 9, [pair[1]]: 9 }).answer.status).toBe("infeasible");
    const blocked = study(a, undefined, {remote:14});
    const pinRow = blocked.problem.rows.findIndex(r=>r.id==="pin/remote/lower");
    expect(separation(blocked,pinRow)).toMatchObject({
      shortfall:decimal(.2), single:{path:"remote",direction:"lower",required:decimal(14),opposing:decimal(13.8)}
    });
    expect(study(a, undefined, { remote: .19 }).answer.status).toBe("infeasible");
    expect(study(a, undefined, { remote: .2 }).answer.status).toBe("optimal");
    expect(() => study(a, undefined, { missing: 1 })).toThrow("Unknown");
    expect(() => projection(pinned, ["remote","unknown"])).toThrow("different");
  });

  it("recomputes the rate through the numerical engine and compares both queues at two step sizes", () => {
    const a = original(), s = study(a);
    for (const i of s.start.failures) {
      const r = compare(a,s,s.problem.rows[i].id);
      expect(r.proposed.trace).toHaveLength(193);
      expect(r.current.first).toBe(.125);
      expect(r.current.agrees && r.proposed.agrees).toBe(true);
      expect(r.proposed.first).toBeNull();
      expect(r.proposed.trace.at(-1)).toBeCloseTo(100,10);
      expect(r.current.trace.at(-1)!).toBeGreaterThan(100);
      expect(r.proposed.drift).toBeLessThan(1e-9);
    }
    expect(() => compare(a,s,"domain/remote/upper")).toThrow("rate");
  });

  it("checks the exact proof outside the app and rejects altered values and contradictions", () => {
    const a = original(), source = design();
    source.limits[1].max = 30;
    const s = study(a,source);
    expect(s.answer.status).toBe("infeasible");
    expect(() => projection(s,pair)).toThrow("conflict");
    for (const trial of [s,study(a)]) {
      const raw = certificate(trial);
      const independent = check(raw);
      expect(independent.status).toBe(0);
      expect(JSON.parse(independent.stdout)).toMatchObject({ verified: trial.answer.status, rows: 30 });
      expect(check({ ...raw, external_action_authorized: true }).status).toBe(1);
      const altered = JSON.parse(JSON.stringify(raw));
      altered.answer.dual[0].multiplier = "1/7";
      expect(check(altered).status).toBe(1);
    }
  });

  it("carries nested pricing, local margins and limits through composition, extraction and reuse", () => {
    let a = assemble(book(12,.25,"hour",component("national","National desk","Two installations",[])));
    for (const path of ["north","south"]) a = assemble(nest(a,"",regionalService(),path).book);
    const plan = agreements(a);
    expect(plan.limits).toHaveLength(4);
    expect(plan.design.controls).toHaveLength(8);
    expect(new Set(plan.limits.map(r=>r.owner))).toEqual(new Set(["north","south"]));
    expect(study(a).best?.cost).toEqual(decimal(194.08));
    const s = study(assemble(extract(a,"south")));
    expect(commands(s)?.settings).toEqual(command);
    plan.design.limits.push({ name:"National pool", factors:{"north.remote":1,"south.remote":1}, max:20 });
    expect(study(a,plan.design).best?.cost.cmp(decimal(194.08))).toBe(1);
    plan.design.controls[0].tolerance=0;
    expect(() => study(a,plan.design)).toThrow("tolerance");
    expect(extract(assemble(adaptiveCooling()),"hall").adaptive).toBeUndefined();
  });

  it("does not weaken child contracts or certify unsupported products, hidden delays or missing bounds", () => {
    const a = original(), d = design();
    for (const update of [{lo:2},{tolerance:0}]){
      expect(() => study(a, { ...d, controls: [{ ...d.controls[0], ...update }, ...d.controls.slice(1)] })).toThrow();
    }
    expect(() => study(a,{...d, controls:d.controls.slice(1)})).toThrow("installed control");
    expect(() => study(a,{...d, controls:[...d.controls,d.controls[0]]})).toThrow("duplicate");
    expect(() => study(a,{...d, limits:[{name:"bad",max:4,factors:{remote:0}}]})).toThrow("nonzero");
    expect(() => study(a,{...d, limits:[{name:"bad",max:4,factors:{absent:1}}]})).toThrow("Unknown");
    const b = regionalService();
    const part = b.definitions[0].parts.find(p=>p.id==="east_share")!;
    if (part.kind==="auxiliary") part.equation="remote * mobile / unit_rate";
    b.definitions[0].parts.push(constant("unit_rate","Reference",1,"case/hour"));
    expect(() => study(assemble(b))).toThrow("multiply");
    const c = regionalService();
    c.definitions[0].links[0].delay={order:1,time:1};
    expect(() => study(assemble(c))).toThrow("delay");
    const f = regionalService();
    delete f.definitions[2].operating!.stocks;
    expect(() => study(assemble(f))).toThrow("limits");
  });

  it("keeps valid rational optima when an equality has no decimal implementation", async () => {
    const def = component("ratio","Ratio","One third.", [constant("gain","Gain",.2), read("out","Scale","gain * 3")]);
    def.joint = { controls:[{path:"gain",lo:0,hi:1,cost:1,tolerance:0}], euler:false, limits:[
      {name:"Maximum", factors:{gain:3},max:1},{name:"Minimum", factors:{gain:-3},max:-1}] };
    const a = assemble(book(1,.1,"hour",def)), s = study(a);
    expect(String(s.best?.cost)).toBe("1/3");
    expect(commands(s)).toBeUndefined();
    const { expected } = await pin(a,s);
    await expect(propose(a,{expected,save:"allocation"})).rejects.toThrow("decimal");
  });

  it("binds an exact matrix to the source, prices and pins before writing a new version", async () => {
    const a = original(), s = study(a), file = await pin(a,s);
    const result = await restore(a, JSON.stringify(file));
    expect(result.result.answer).toEqual(s.answer);
    await expect(restore(a, JSON.stringify({...file,pins:{remote:5}}))).rejects.toThrow("differ");
    const { expected } = file;
    await expect(propose(a,{expected,pins:{remote:13},save:"allocation"})).rejects.toThrow("again");
    const next = await propose(a,{expected,save:"allocation"});
    expect(study(next).start.failures).toHaveLength(0);
    expect(study(a).start.failures).toHaveLength(2);
    await expect(restore(next,JSON.stringify(file))).rejects.toThrow("original");
    const p = await pin(a,study(a,undefined,{remote:10}));
    await expect(propose(a,{expected:p.expected,pins:p.pins,save:"design"})).rejects.toThrow("temporary");
  });
});
