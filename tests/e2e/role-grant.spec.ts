import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

test("fills only reviewed role permissions in the signed token form and never provisions implicitly", async ({page,baseURL}) => {
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL ?? ""),
    "A disposable signed loopback workspace is required.");
  test.setTimeout(85000);
  let writes = 0;
  page.on("request",r => {
    if (new URL(r.url()).pathname.startsWith("/api/settings/tokens") && r.method() !== "GET") writes++;
  });
  await page.goto("/settings/tokens?view=fleet");
  const board = page.locator(".fr-board");
  await expect(board.locator(".fr-narrative")).toContainText("6 roles for 8 jobs",{timeout:25000});
  const action = (name:string) => page.getByRole("button",{name,exact:true});
  const download = async (name:string) => {
    const done = page.waitForEvent("download");
    await action(name).click();
    return JSON.parse(await readFile(await (await done).path(),"utf8"));
  };
  const preview = await download("Export assignment");
  expect(preview.mcpTools).toEqual(["check_states","inspect_assembly","inspect_experiment","simulate_assembly"]);
  await action("Use in token form").click();
  await expect(board).toBeHidden();
  await expect(page.getByPlaceholder("Token name")).toHaveValue(/Role 3/);
  await expect(page.locator(".ag-scope")).toContainText("MCP only");
  const first = await download("Export access plan");
  expect(first.capabilities).toEqual(preview.capabilities);
  expect(first.mcpTools).toEqual(preview.mcpTools);
  await expect(action("Create token")).toBeEnabled();
  await action("Fleet roles").click();
  await expect(board).toBeVisible();
  await action("Inspect role 5 for plant").click();
  const next = await download("Export assignment");
  expect(next.changes).toEqual(["save_assembly"]);
  await action("Use in token form").click();
  await expect(page.getByPlaceholder("Token name")).toHaveValue(/Role 5/);
  const second = await download("Export access plan");
  expect(second.mcpTools).toEqual(next.mcpTools);
  expect(second.capabilities.slice().sort()).toEqual(next.capabilities);
  expect(writes).toBe(0);
});
