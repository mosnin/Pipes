import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function open(page:Page,width:number,sample:string) {
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/")) errors.push("private request");});
  await page.setViewportSize({width,height:width>800?950:844});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+sample+"&view=states&panel=progress");
  const studio=page.locator(".studio");
  await expect(studio).toHaveAttribute("data-ready","true",{timeout:60000});
  const progress=studio.locator(".pr");
  await expect(progress.getByRole("heading",{name:"Service cycle",exact:true})).toBeVisible();
  const button=(name:string)=>studio.getByRole("button",{name,exact:true});
  async function menu(name:string,value:string) {
    await button(name).press("Enter");
    await page.getByRole("menuitemradio",{name:value,exact:true}).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  }
  async function shot(stage:string) {
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/cycles-"+stage+"-"+width+".png",animations:"disabled"
    });
  }
  async function proof() {
    const pending=page.waitForEvent("download");
    await button("Proof JSON").click();
    return JSON.parse(await readFile(await (await pending).path(),"utf8"));
  }
  return {studio,button,menu,shot,proof,progress};
}

for(const width of [1440,390,320]) test("coordinates nested teams and verifies a stored cycle at "+width,async({page})=>{
  const {studio,progress,button,proof,shot}=await open(page,width,"fleet");
  await expect(progress.locator(".pr-status")).toHaveText("Ready for review");
  await expect(progress.locator(".pr-facts")).toContainText("446 / 446");
  await expect(progress.locator(".pr-check")).toContainText("15/15 rules pass");
  await shot("fleet");
  const history=progress.getByRole("region",{name:"Service timeline"});
  await history.evaluate(n=>n.scrollIntoView({block:"start"}));
  expect(await history.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBeTruthy();
  await button("Trace longest gap for west.vision.served").click();
  await expect(history).toContainText("0 / 28");
  await button("Next event").click();
  await expect(history).toContainText("1 / 28");
  await button("Previous event").click();
  await shot("gap");
  await button("Full cycle").click();
  await expect(history).toContainText("0 / 23");
  await button("Edit order").click();
  await button("Group by system").click();
  await expect(progress.locator(".pr-status")).toHaveText("Scenario on hold");
  await expect(progress.locator(".pr-gate")).toContainText("Missed west.grant_language");
  await expect(button("Apply to draft")).toBeDisabled();
  const held=await proof();
  expect(held.candidate).toBeUndefined();
  expect(held.trial.after.missed).toBe(9);
  await shot("group");
  await button("Interleave systems").click();
  await button("Done").click();
  const data=await proof();
  expect(data.format).toBe("fabric1.progress.v2");
  expect(data.services.map((s:{returnWithin:number})=>s.returnWithin)).toEqual([19,28,19,28,19,30]);
  expect(data.candidate.definitions[0].protocol.blocks.length).toBe(8);
  expect(data.source.definitions[0].protocol).toBeUndefined();
  expect(data.candidate.definitions[0].protocol.rotation.goals).toEqual(data.cycle);
  await button("Review checks").click();
  await button("Apply to draft").click();
  await expect(studio).toContainText("72 of 83,607,552 combinations reached");
  await expect(studio).toContainText("15/15 rules passed");
  await button("Progress policy").click();
  await expect(progress.locator(".pr-status")).toHaveText("Already guaranteed");
  await expect(button("Edit order")).toHaveCount(0);
  const verified=await proof();
  expect(verified.cycle).toBeUndefined();
  expect(verified.rank.length).toBe(72);
  await button("Replay scenario").click();
  await expect(studio).toContainText("18 fired · 0 blocked · 0 unavailable");
  await shot("replay");
});

for(const width of [1366,390]) test("reorders a cycle and switches back to a single obligation at "+width,async({page})=>{
  const {progress,button,menu,shot,proof}=await open(page,width,"lab");
  await expect(progress.locator(".pr-gate")).toContainText("18 fired, 2 blocked");
  await button("Edit order").click();
  await button("Move vision.served earlier").click();
  await expect(button("Apply to draft")).toBeDisabled();
  await button("Move vision.served later").click();
  await expect(button("Apply to draft")).toBeEnabled();
  await button("Remove planning.served").click();
  await expect(button("Remove vision.served")).toBeDisabled();
  await expect(progress.locator(".pr-status")).toHaveText("Rule conflict");
  await menu("Add checkpoint","planning.served · Result recorded");
  await button("Done").click();
  await expect(progress.locator(".pr-status")).toHaveText("Ready for review");
  const data=await proof();
  expect(data.services.map((s:{first:number})=>s.first)).toEqual([2,5,8]);
  expect(data.services.map((s:{returnWithin:number})=>s.returnWithin)).toEqual([9,9,9]);
  await menu("Checkpoint","Result recorded · vision.served");
  await expect(progress.locator(".pr-status")).toHaveText("Rule conflict");
  await expect(progress.getByRole("heading",{name:"Recurring checkpoint"})).toBeVisible();
  await button("Service cycle").click();
  await expect(progress.locator(".pr-status")).toHaveText("Ready for review");
  await shot("lab");
});
