// @vitest-environment node
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { assemble } from "@/domain/studio/assemble";
import { book, component, mount, constant, stock, flow, carry, outside } from "@/domain/studio/examples/helpers";
import { regionalService } from "@/domain/studio/examples/regional-service";
import { decimal } from "@/domain/studio/invariance/fraction";
import { study, projection, commands } from "@/domain/studio/joint/study";

describe("allocation reference and scale", () => {
  it("agrees with independent Python intersections, all projection vertices, pins and the reduced reserve", () => {
    const sample = regionalService(), a = assemble(sample);
    const result = study(a);
    const ref = JSON.parse(execFileSync("python3",["-B","scripts/verify-regional-service.py"],{ encoding:"utf8" }));
    expect(result.best?.values.map(String)).toEqual(ref.best);
    expect(String(result.best?.cost)).toBe(ref.cost);
    expect(ref.vertices).toBe(21);
    const pair = ["east.queue.local","west.queue.local"] as const;
    const poly = projection(result, pair);
    expect(poly.ring.map(v => [String(v.u),String(v.v)])).toEqual(ref.projection);
    const pinned = study(a, undefined, {[pair[0]]:7.44,[pair[1]]:5.56});
    expect(pinned.best?.values.map(String)).toEqual(ref.pinned);
    expect(String(pinned.best?.cost)).toBe(ref.pinnedCost);
    const d = sample.definitions[0].joint!;
    d.limits[0].max = 14;
    expect(String(study(a,d).best?.cost)).toBe(ref.reducedCost);
    expect(ref.lowCapacityVertices).toBe(0);
  }, 15000);

  it("coordinates twelve complete service systems and rejects a thirteenth on the declared control budget", () => {
    const sample = regionalService(), conf = component("coverage","National desk","Independent divisions",
      Array.from({length:12}, (_, i) => mount("site_"+i,"Region "+i,"service")));
    const model = book(24,.25,"hour",conf,...sample.definitions);
    const s = study(assemble(model));
    expect(s.problem.axes).toHaveLength(48);
    expect(s.problem.rows).toHaveLength(360);
    expect(s.problem.spec.stocks).toHaveLength(24);
    expect(s.best?.cost).toEqual(decimal(1164.48));
    expect(Object.keys(commands(s)!.settings)).toHaveLength(48);
    expect(s.answer.dual.length).toBe(48);
    conf.parts.push(mount("extra","Extra site","service"));
    expect(() => study(assemble(model))).toThrow("48");
  }, 30000);

  it("distinguishes continuous containment from Euler containment at the opposite face", () => {
    const d = component("tank","Tank","One filling valve opens as volume falls.",[
      constant("gain","Valve rate",1,"1/hour"),constant("full","Tank limit",10,"litre"),
      outside(),flow("fill","Filling","gain * (full - level)","litre/hour"),stock("level","Level",0,"litre")
    ],carry("outside","fill","level"));
    d.operating = { stocks:[{path:"level",lo:0,hi:10}] };
    d.joint = { controls:[{path:"gain",cost:-1,lo:0,hi:3,tolerance:.1}],limits:[],euler:false };
    const model = book(6,1,"hour",d);
    const loose = study(assemble(model));
    expect(loose.best?.values[0]).toEqual(decimal(2.9));
    d.joint.euler=true;
    const strict=study(assemble(model));
    expect(strict.best?.values[0]).toEqual(decimal(.9));
    expect(strict.start.failures.map(i=>strict.problem.rows[i].kind)).toEqual(["step"]);
  });
});
