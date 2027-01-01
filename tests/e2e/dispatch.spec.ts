import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { workspace } from "./schedule-workspace";

const line="example=shifts&view=schedules";
for(const width of [1440,390,320])test("assigns control, explains a loss and exports a reusable policy at "+width,async({page})=>{
  const {ui,board,button,shot,download}=await workspace(page,width,line);
  await button("Run 16 schedules").click();
  await button("Dispatch policy").click();
  await expect(board.locator(".dp-facts")).toContainText("6 / 8");
  await shot("policy",".dp-status");
  await button("Inspect A on turn 1").click();
  await expect(board.locator(".dp-walk")).toContainText("Turn 2 of 4 · Dispatcher");
  await shot("strategy",".dp-model");
  await button("Inspect A on turn 2").click();
  await expect(board.locator(".dp-walk")).toContainText("hypothetical");
  await button("Dispatcher on turn 3").click();
  await expect(board.locator(".dp-status")).toContainText("No viable policy");
  await expect(button("Open policy draft")).toHaveCount(0);
  await shot("counterexample",".dp-witness");
  await button("Reserve turn 2 for outside requests").click();
  await expect(button("Dispatcher on turn 2")).toBeDisabled();
  await expect(board.locator(".dp-facts")).toContainText("4 / 8");
  await button("Reserve turn 2 for outside requests").click();
  await button("Control 2, 3, 4 · 8 retained").click();
  await shot("all-passing",".dp-graph");
  await button("Inspect order 5 BABA").click();
  await expect(board.locator(".sg-detail")).toContainText("Order 5");
  await button("Dispatch policy").click();
  await expect(board.locator(".dp-facts")).toContainText("8 / 8");
  const pending=page.waitForEvent("download");
  await button("Lean proof").click();
  const proof=await readFile(await (await pending).path(),"utf8");
  expect(proof).toContain("theorem language");
  expect(proof).toContain("selected : List Nat := [2,3,4]");
  const book=await download("Policy JSON");
  expect(book.root).toBe("dispatch");
  expect(book.scenarios.map((s:{id:string})=>s.id)).toEqual(["order_5","order_15"]);
  await button("Open policy draft").click();
  await expect(ui.getByText("Turn policy",{exact:true}).first()).toBeVisible();
  await shot("draft",".st-header");
});

for(const width of [1440,390,320])test("replays all admitted press orders before opening the nested system at "+width,async({page})=>{
  const {ui,button,board,shot,download}=await workspace(page,width,line);
  await button("Run 16 schedules").click();
  await button("Dispatch policy").click();
  const choose=async(value:string)=>{
    await button("Completion check").click();
    await page.getByRole("menuitemradio",{name:value,exact:true}).click();
  };
  await choose("Observe one order");
  await button("Rehearse order").click();
  await expect(board.locator(".dp-review")).toContainText("turn_policy.complete",{timeout:30000});
  const observed=await download("Review JSON");
  expect(observed).toMatchObject({verified:false,order:5,states:343,witnesses:[{attempts:42},{samples:641}]});
  await shot("observation",".dp-review");
  await choose("Preserve detours");
  await expect(board.locator(".dp-review")).toHaveCount(0);
  await button("Protect progress").click();
  await expect(board.locator(".dp-review")).toContainText("Completion verified",{timeout:30000});
  await shot("progress",".dp-review");
  expect(await download("Review JSON")).toMatchObject({status:"verified",orders:6,counter:{event:"transfer",values:2},
    proof:{returnWithin:56,guards:5},replay:{runs:12,values:148176}});
  await choose("Direct progress");
  await button("Protect progress").click();
  await expect(board.locator(".dp-review")).toContainText("within 40 events",{timeout:30000});
  await button("Open coordinated draft").click();
  await expect(ui.locator(".st-scenario-nav")).toContainText("Rehearse order 5");
  await expect(ui).toContainText("47 fired");
  await shot("nested",".st-scenario-nav");
});

for(const width of [1366,390])test("keeps all 64 fleet schedules and checks the parent's published requirements at "+width,async({page})=>{
  const {board,shot,button,download}=await workspace(page,width);
  await button("Run 64 schedules").click();
  await button("Dispatch policy").click();
  await expect(board.locator(".dp-facts")).toContainText("64 / 64");
  await expect(board.locator(".dp-model")).toContainText("127 histories share 7 states");
  await shot("folded",".dp-model");
  await button("Protect progress").click();
  await expect(board.locator(".dp-review")).toContainText("Completion verified",{timeout:45000});
  const v=await download("Review JSON");
  expect(v).toMatchObject({orders:64,proof:{returnWithin:61,guards:12},after:{states:4959,rules:16},
    replay:{runs:64,required:6,attempts:1327,values:461997}});
  await shot("verified",".dp-review");
  await button("Design").click();
  await page.getByRole("menuitemradio",{name:"Both designs"}).click();
  await expect(button("Protect progress")).toHaveCount(0);
  await expect(board.locator(".dp-status")).toContainText("19 / 19");
});
