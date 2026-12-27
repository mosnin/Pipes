import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function open(page:Page,width:number,query:string) {
  const errors:string[]=[];
  test.setTimeout(110000);
  page.setDefaultTimeout(16000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/")) errors.push("unexpected API request");});
  await page.setViewportSize({width,height:width>800?950:844});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?view=states&panel=progress&"+query,{timeout:65000});
  const studio=page.locator(".studio"),ui=studio.locator(".pr");
  await expect(studio).toHaveAttribute("data-ready","true",{timeout:60000});
  await expect(ui).toBeVisible();
  const button=(name:string)=>ui.getByRole("button",{name,exact:true});
  const compare=ui.getByRole("region",{name:"Command comparison"});
  const table=compare.getByRole("table",{name:"Control policies"});
  async function shot(name:string,selector=".pr-compare") {
    await ui.locator(selector).first().evaluate(s=>s.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(resolve));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await ui.locator(".pr-controls,.pr-choose,.pr-compare,.pr-compare-body,.pr-attempts,.pr-walk,.pr-require,.pr-attempt,.pr-command,table")
      .evaluateAll(rows=>rows.filter(r=>r.scrollWidth>r.clientWidth+1).map(r=>r.className));
    expect(wide).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/requirements-"+name+"-"+width+".png",animations:"disabled"
    });
  }
  async function proof() {
    const pending=page.waitForEvent("download");
    await button("Proof JSON").click();
    return JSON.parse(await readFile(await (await pending).path(),"utf8"));
  }
  return {ui,button,table,studio,compare,proof,shot};
}

for(const width of [1440,390,320]) test("requires two shifts and separates opposition from starvation at "+width,async({page})=>{
  const {ui,studio,button,table,compare,proof,shot}=await open(page,width,
    "example=fleet&cycle=all&preference=direct&required=handover,west");
  await expect(ui.locator(".pr-gate")).toContainText("2 required scenarios passed · 36 fired, 0 blocked");
  await expect(table.getByRole("row").nth(1).getByRole("cell")).toHaveText(["18","17 events","19 events","10"]);
  await expect(table.getByRole("row").nth(2).getByRole("cell")).toHaveText(["0","26 events","28 events","8"]);
  await expect(compare).toContainText("12 required choices");
  await expect(compare).toContainText("2 / 2 GPU reserved");
  await expect(compare.locator(".pr-command")).toContainText("Allow · west.grant_language");
  await shot("both");
  await button("Next attempt").click();
  await expect(compare.locator(".pr-command")).toContainText("External");
  await button("Previous attempt").click();
  await button("Inspect S3").click();
  await expect(ui.locator(".pr-inspect")).toBeFocused();
  await expect(ui.locator(".pr-options")).toContainText("Required by scenario");
  await shot("inspect",".pr-inspect");
  await button("Reserve the first turn").click();
  await expect(ui.getByRole("alert")).toContainText("same state");
  await expect(ui.getByRole("alert")).toContainText("east.grant_language at S0");
  await expect(button("Apply to draft")).toHaveCount(0);
  await expect(button("Proof JSON")).toHaveCount(0);
  await shot("opposite",".pr-choose");
  await button("Clear requirements").click();
  await expect(ui.locator(".pr-status")).toHaveText("Scenario on hold");
  await expect(button("Apply to draft")).toBeDisabled();
  await button("Require commands").click();
  await expect(ui.locator(".pr-status")).toHaveText("Ready for review");
  await button("Nine east batches").click();
  await expect(ui.locator(".pr-status")).toHaveText("No guarantee");
  await expect(ui.locator(".pr-warning").first()).toContainText("No controller");
  await expect(button("Apply to draft")).toHaveCount(0);
  const blocked=await proof();
  expect(blocked.format).toBe("fabric1.progress.v3");
  expect(blocked.candidate).toBeUndefined();
  expect(blocked.contract.ok).toBe(false);
  await shot("loop");
  await button("Nine east batches").click();
  await button("West starts first").click();
  const ok=await proof();
  expect(ok.contract).toMatchObject({ids:["handover","west"],keep:12,attempts:36,ok:true});
  expect(ok.candidate.definitions[0].protocol.rotation.goals).toEqual(ok.cycle);
  await button("Review checks").click();
  await button("Apply to draft").click();
  await expect(studio).toContainText("15/15 rules passed");
  await expect(studio).toContainText("107 of 83,607,552");
});

for(const width of [1280,390]) test("keeps gauge checks under the shorter policy at "+width,async({page})=>{
  const {ui,button,table,compare,proof,shot}=await open(page,width,"example=line&rule=pair&preference=direct");
  await expect(button("Apply to draft")).toBeDisabled();
  await button("Require commands").click();
  await expect(ui.locator(".pr-gate")).toContainText("22 fired, 2 blocked");
  await expect(table.getByRole("row").nth(1).getByRole("cell")).toHaveText(["2","9 events","11 events","6"]);
  await expect(table.getByRole("row").nth(2).getByRole("cell")).toHaveText(["0","10 events","12 events","8"]);
  await compare.getByRole("button",{name:/Attempt 6 · right.fixture.release/}).click();
  await expect(compare).toContainText("Block · right.fixture.release");
  await expect(button("Inspect S28")).toBeEnabled();
  await shot("press");
  expect((await proof()).contract).toMatchObject({attempts:24,keep:8,cut:1,ok:true});
  await expect(button("Apply to draft")).toBeEnabled();
});
