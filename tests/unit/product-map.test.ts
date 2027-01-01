// @vitest-environment node
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { areaFor, findAreas, groups, platform, platformIndex } from "@/domain/product/map";
import { listSkills } from "@/lib/skills/catalog";
import manifest from "../../public/.well-known/admetos-app.json";

it("maps every shipped MCP tool and skill and resolves related areas", () => {
  const map = platformIndex();
  const names = new Set(platform.map((area) => area.id));
  expect(names.size).toBe(platform.length);
  expect(new Set(platform.map(area=>area.title.toLowerCase())).size).toBe(platform.length);
  expect(new Set(platform.map((area) => area.group))).toEqual(new Set(groups));
  expect(new Set(platform.flatMap((area) => area.tools))).toEqual(new Set(manifest.mcp.tools.map((t) => t.name)));
  expect(new Set(platform.flatMap((area) => area.skills))).toEqual(new Set(listSkills().map((s) => s.name)));
  expect(map.tools).toBe(manifest.mcp.tools.length);
  expect(map.skills).toBe(listSkills().length);
  for (const item of platform) {
    for (const id of item.next) expect(names.has(id), id).toBe(true);
    expect(item.guide).toMatch(/^[a-z-]+$/);
    expect(item.routes.length).toBeGreaterThan(0);
    if (item.sample) expect(item.sample).toMatch(/^\/(projects|agents|monitor|map|evaluations|settings|systems|studio|dashboard)\b/);
  }
});

it("accounts for every signed-in page except generic object redirects", () => {
  function pages(dir: string, route = ""): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry): string[] => {
      if (entry.isDirectory()) return pages(join(dir, entry.name), route + "/" + entry.name.replace(/^\[.*\]$/, "*"));
      return entry.name === "page.tsx" ? [route] : [];
    });
  }
  const actual = new Set(pages("src/app/(app)"));
  actual.delete("/o/*/*");
  const routes = new Set(platform.flatMap((a) => a.routes.map(([, p]) => p.split("?")[0].replace(/\{[a-z]+\}/g, "*"))));
  // Templates has a public route and also appears inside the app sidebar.
  routes.delete("/templates");
  expect(routes).toEqual(actual);
});

it("finds the primary surface for every tool, gateway alias and skill without hiding secondary uses", () => {
  for (const t of manifest.mcp.tools) {
    const expected = areaFor(t.name)!;
    expect(expected.tools).toContain(t.name);
    expect(areaFor(" pipes_" + t.name.toUpperCase() + " ")).toBe(expected);
    expect(findAreas("pipes_" + t.name)[0]).toBe(expected);
  }
  for (const area of platform) {
    expect(areaFor(area.id)).toBe(area);
    for (const s of area.skills) expect(findAreas(s)[0]?.skills).toContain(s);
  }
  expect(findAreas("register_benchmark").map((a) => a.id)).toEqual(["answers", "routing", "rules", "review-agreement", "cutoffs"]);
  expect(findAreas("get_benchmark").map((a) => a.id)).toEqual(["answers", "rules", "feedback", "review-agreement", "cutoffs"]);
  expect(areaFor("compare-review-cutoffs")?.id).toBe("cutoffs");
  expect(areaFor("design-from-scenarios")?.sample).toBe("/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west");
  expect(areaFor("bound-material-origin")?.sample).toBe("/studio?example=water&view=origins");
  expect(areaFor("compose-shared-storage")?.sample).toBe("/studio?example=grid&view=sharing");
  expect(areaFor("reconcile-a-system")?.sample).toBe("/studio?example=motors&view=balance");
  expect(areaFor("track-study-evidence")).toMatchObject({id:"study-tracking",guide:"study-tracking",tools:["get_evaluation"]});
  expect(areaFor("choose-readings")).toMatchObject({id:"watch",guide:"sensor-policy"});
  expect(areaFor("compare-interfaces")).toMatchObject({id:"interfaces",guide:"interfaces"});
  expect(areaFor("verify-handoffs")).toMatchObject({id:"switching",guide:"switching"});
  expect(areaFor("check-stability")).toMatchObject({id:"stability",sample:"/studio?example=regulator&view=stability",guide:"stability"});
  expect(areaFor("confirm-signal-round")).toMatchObject({id:"signal-rounds",sample:"/studio?example=shifting&view=signals&panel=round",guide:"signal-rounds"});
  expect(areaFor("share-signals")).toMatchObject({id:"signal-planning",sample:"/studio?example=shifting&view=signals",guide:"signal-planning"});
  expect(areaFor("coordinate-controls")).toMatchObject({id:"joint-controls",sample:"/studio?example=regional&view=joint",guide:"joint-controls"});
  expect(areaFor("design-a-measurement-policy")).toMatchObject({id:"measurement-policies",sample:"/studio?example=adaptive&view=adaptive",guide:"measurement-policies"});
  expect(areaFor("check-operating-limits")).toMatchObject({id:"operating-limits",sample:"/studio?example=thermal&view=invariance",guide:"operating-limits"});
  expect(areaFor("choose-an-operating-policy")).toMatchObject({id:"operating-policy",sample:"/studio?example=drift&view=choice&panel=sensors",guide:"operating-policy"});
  expect(areaFor("check-continuous-limits")).toMatchObject({id:"continuous-limits",sample:"/studio?example=drift&view=continuous&panel=alias",guide:"continuous-limits"});
  expect(areaFor("stress-test-a-system")).toMatchObject({id:"stress-grid",sample:"/studio?example=regulator&view=tuning&panel=stress",guide:"stress-grid"});
  expect(areaFor("tune-a-system")).toMatchObject({id:"design-tuning",sample:"/studio?example=crane&view=tuning",guide:"design-tuning"});
  expect(areaFor("check-sensitivity")).toMatchObject({id:"sensitivity",sample:"/studio?example=drive&view=sensitivity",guide:"sensitivity"});
  expect(areaFor("align-system-clocks")).toMatchObject({id:"system-clocks",sample:"/studio?example=compute&view=library&clock=radiator",guide:"system-clocks"});
  expect(areaFor("check-dispatch-delay")).toMatchObject({id:"reporting-delay",sample:"/studio?example=bursts&view=schedules&panel=reports",guide:"reporting-delay"});
  expect(areaFor("verify-reservations")).toMatchObject({id:"capacity-proof",sample:"/studio?example=region&view=capacity&panel=proof",guide:"capacity-proof"});
  expect(areaFor("check-allowances")).toMatchObject({id:"replacement-limits",sample:"/studio?example=regions&view=capacity&panel=allowance",guide:"replacement-limits"});
  expect(areaFor("select-measurements")).toMatchObject({id:"measurement-trace",sample:"/studio?example=region&view=scale&panel=diagnosis",guide:"measurement-trace"});
  expect(areaFor("trace-shared-loads")).toMatchObject({id:"shared-conditions",sample:"/studio?example=region&view=scale&panel=conditions",guide:"shared-conditions"});
  expect(areaFor("compare-pool-limits")).toMatchObject({id:"joint-capacity",sample:"/studio?example=region&view=scale",guide:"joint-capacity"});
  expect(areaFor("test-installed-modes")).toMatchObject({id:"installed-modes",sample:"/studio?example=twin&view=modes",guide:"installed-modes"});
  expect(areaFor("plan-startup")).toMatchObject({id:"startup",sample:"/studio?example=yard&view=wiring&panel=fallbacks",guide:"startup"});
  expect(areaFor("synthesize-wiring")).toMatchObject({id:"wiring",sample:"/studio?example=yard&view=wiring",guide:"wiring"});
  expect(areaFor("check-workspace-connections")).toMatchObject({id:"connections",sample:"/systems?network=delivery&view=connections",guide:"workspace-connections"});
  expect(areaFor("run-study-batch")).toMatchObject({id:"study-batches",sample:"/evaluations?example=recovery&view=batch&mix=70,20,10&shift=10",guide:"study-batches"});
  expect(areaFor("run-a-study")).toMatchObject({id:"agent-studies",sample:"/evaluations?example=recovery&view=agent",guide:"agent-studies"});
  expect(areaFor("stress-test-a-policy")).toMatchObject({id:"operating-range",sample:"/evaluations?example=recovery&view=stress",guide:"operating-range"});
  expect(areaFor("evaluate-without-launch")).toMatchObject({id:"grants",sample:"/settings?view=access",guide:"agent-permissions"});
  expect(areaFor("coordinate-turn-systems")?.sample).toBe("/systems?network=plants&view=pool&policy=coordinated");
  expect(areaFor("reserve-shared-capacity")?.sample).toBe("/systems?network=plants&view=pool");
  expect(areaFor("record-policy-turn")?.sample).toBe("/systems?network=plants");
  expect(areaFor("design-turn-policy")?.sample).toBe("/studio?example=shifts&view=schedules");
  expect(areaFor("test-schedules")?.sample).toBe("/studio?example=bursts&view=schedules");
  expect(areaFor("bound-event-memory")?.sample).toBe("/studio?example=fleet&view=states&panel=progress&cycle=all&preference=direct&required=handover,west,solo");
  expect(areaFor("coordinate-service")?.sample).toBe("/studio?example=fleet&view=states&panel=progress");
  expect(areaFor("ensure-progress")?.sample).toBe("/studio?example=line&view=states&panel=progress");
  expect(findAreas("pipes_check_states").map(a=>a.id)).toContain("progress");
  expect(areaFor("run-feedback")?.id).toBe("feedback");
  expect(areaFor("pipes_get_benchmark")?.id).toBe("answers");
  expect(areaFor("run-handoff-observer")).toMatchObject({id:"observers",guide:"handoff-observers",tools:["work_project"]});
  expect(areaFor("observe-a-handoff")).toMatchObject({id:"timed-handoffs",guide:"handoff-projects",sample:"/studio?example=transfer&view=transition&panel=handoff"});
  expect(areaFor("plan-repairs")).toMatchObject({id:"repairs",sample:"/studio?example=inference&view=reliability&panel=repairs",tools:["plan_repairs"]});
  expect(areaFor("test-dispatch-windows")).toMatchObject({id:"arrival",sample:"/studio?example=transfer&view=transition",tools:["check_transition"]});
  expect(areaFor("rehearse-a-transition")).toMatchObject({id:"transitions",sample:"/studio?example=changeover&view=transition",tools:["check_transition"]});
  expect(areaFor("explain-system-changes")).toMatchObject({id:"contributions",sample:"/studio?example=packing&view=contributions",tools:["explain_change"]});
  expect(areaFor("compare-joint-designs")?.sample).toBe("/studio?example=crane&view=architecture");
  expect(findAreas("work_project")[0].id).toBe("fleet");
  expect(findAreas("test-system-answers")[0].id).toBe("answers");
  expect(areaFor("constructor")).toBeUndefined();
});
