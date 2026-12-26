// @vitest-environment node
import { it, expect } from "vitest";
import { createSample } from "@/app/preview/sample";
import { GET } from "@/app/api/skills/route";
import { parseSkill, listSkills } from "@/lib/skills/catalog";
import { strFromU8, unzipSync } from "fflate";

it("can exercise the guest runtime in isolation, never skipping a human gate", async () => {
  const guest = createSample();
  const { projects: [project], reports: [report] } = guest.snapshot();
  expect(project).toMatchObject({ completed: 1, state: "running" });
  expect(report.lower).toBeGreaterThanOrEqual(0.9);
  expect(guest.team(project.id)).toBe(3);
  expect(guest.snapshot().projects[0].reviews).toEqual(["signoff"]);
  expect(guest.team(project.id)).toBe(0);
  await guest.write({ action: "command", project: project.id, command: { op: "decide", approve: true, taskId: "signoff", result: "OK" } });
  expect(guest.snapshot().projects[0].state).toEqual("completed");
  expect(createSample().snapshot().projects[0].completed).toEqual(1);
});

it("creates safe, portable skill archives using only public catalog entries", async () => {
  const get = (query = "") => GET(new Request("https://fabric1.si/api/skills" + query));
  const read = async (r: Response) => unzipSync(new Uint8Array(await r.arrayBuffer()));
  const files = await read(get());
  expect(Object.keys(files)).toHaveLength(listSkills().length);
  for (const [path, bytes] of Object.entries(files)) expect(path).toBe(parseSkill(strFromU8(bytes)).name + "/SKILL.md");
  expect(get("?name=../../etc").status).toBe(404);
  expect(Object.keys(await read(get("?name=work-a-project")))).toEqual(["work-a-project/SKILL.md"]);
});
