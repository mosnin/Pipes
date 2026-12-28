// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { agentKit } from "@/lib/skills/agent-kit";

it("ships the same public catalog from the checkout, built kit and server", () => {
  const file = resolve("integrations/fabric1/catalog.json");
  const bytes = Buffer.from(agentKit({})["fabric1/catalog.json"]);
  if (process.env.FABRIC_CATALOG_UPDATE === "1") writeFileSync(file, bytes);
  expect(readFileSync(file, "utf8") === bytes.toString(),
    "After reviewing changes run FABRIC_CATALOG_UPDATE=1 npx vitest run tests/unit/agent-catalog.test.ts").toBe(true);
});
