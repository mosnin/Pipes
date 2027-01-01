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
    const wide=await ui.locator(".pr-controls,.pr-choose,.pr-compare,.pr-compare-body,.pr-attempts,.pr-walk,.pr-require,.pr-attempt,.pr-command,.pr-counter-inputs,.pr-trial,.pr-memory,.pr-designs,.pr-memory-body,table")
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

for(const width of [1440,390,320]) test("separates a burst and applies verified event memory at "+width,async({page})=>{
  const {ui,studio,button,proof,shot}=await open(page,width,
    "example=fleet&cycle=all&preference=direct&required=handover,west,solo");
  const panel=ui.getByRole("region",{name:"Event memory"});
  const cells=panel.getByRole("table",{name:"Repeated visits"}).getByRole("cell");
  await expect(panel).toContainText("At least 3 values");
  await expect(cells).toHaveText(["9","18","27","S45","S45","S45"]);
  await expect(ui.locator(".pr-status")).toHaveText("No guarantee");
  await button("Compare counters").click();
  const trials=panel.locator(".pr-trial");
  await expect(trials).toHaveCount(2);
  for(const [i,row] of [[0,[44,52,44,21,463]],[1,[44,28,36,21,426]]] as const) {
    const entries=trials.nth(i).locator(":scope > div");
    for(const [j,n] of row.entries()) await expect(entries.nth(j+1)).toContainText(String(n));
  }
  await shot("compare",".pr-memory");
  await button("Try Repeat every 3").click();
  await expect(ui.locator(".pr-status")).toHaveText("Ready for review");
  await expect(cells).toHaveText(["9","18","27","S45","S156","S377","1","2","0"]);
  const first=await proof();
  expect(first).toMatchObject({format:"fabric1.progress.v4",counter:{mode:"wrap",values:3},
    memory:{scenario:"solo",minimum:3},contract:{attempts:63,ok:true}});
  await button("Edit counter").click();
  await button("Values").press("Enter");
  await page.getByRole("menuitemradio",{name:"2",exact:true}).click();
  await shot("input",".pr-memory");
  await button("Test counter").click();
  await expect(ui.locator(".pr-status")).toHaveText("No guarantee");
  await expect(button("Apply to draft")).toHaveCount(0);
  await button("Try Stop at 3").click();
  await expect(cells).toHaveText(["9","18","27","S45","S156","S377","1","2","3"]);
  await expect(ui.locator(".pr-gate")).toContainText("3 required scenarios passed · 63 fired, 0 blocked");
  await shot("hold-final",".pr-memory");
  await button("Scenario check").press("Enter");
  await page.getByRole("menuitemradio",{name:"Reserve the first turn",exact:true}).click();
  await expect(ui.locator(".pr-status")).toHaveText("Scenario on hold");
  await expect(button("Apply to draft")).toBeDisabled();
  await expect(panel.getByText("Hold",{exact:true})).toHaveCount(2);
  expect((await proof()).candidate).toBeUndefined();
  await button("Scenario check").press("Enter");
  await page.getByRole("menuitemradio",{name:"Required scenarios only",exact:true}).click();
  const last=await proof();
  expect(last.counter).toEqual({event:"east.grant_language",mode:"saturate",values:4});
  expect(last.candidate.definitions[0].protocol.counter).toEqual({id:"event_count",...last.counter});
  await button("Review checks").click();
  await button("Apply to draft").click();
  await expect(studio).toContainText("15/15 rules passed");
  await expect(studio).toContainText("426 of 334,430,208");
});

for(const width of [1280,390]) test("loads a shared counter and removes it without losing the requirements at "+width,async({page})=>{
  const {ui,button,proof,shot}=await open(page,width,
    "example=fleet&cycle=all&preference=direct&required=handover,west,solo&counter=east.grant_language,saturate,4");
  await expect(ui.locator(".pr-status")).toHaveText("Ready for review");
  await expect(ui.locator(".pr-memory")).toContainText("Stays at 3");
  await shot("loaded",".pr-memory");
  await button("Remove counter").click();
  await expect(ui.locator(".pr-status")).toHaveText("No guarantee");
  await button("Custom counter").click();
  await button("Test counter").click();
  await expect(ui.locator(".pr-status")).toHaveText("Ready for review");
  const result=await proof();
  expect(result.counter).toEqual({event:"east.grant_language",mode:"wrap",values:3});
  expect(result.contract.ids).toEqual(["handover","west","solo"]);
});

for(const width of [1440,390,320]) test("tests shared grants and private counters on each nested site at "+width,async({page})=>{
  const {ui,studio,button,proof,shot}=await open(page,width,
    "example=bursts&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror");
  const panel=ui.getByRole("region",{name:"Event memory"});
  await expect(panel).toContainText("At least 4 values");
  await expect(ui.locator(".pr-status")).toHaveText("No guarantee");
  await button("Compare counters").click();
  await expect(panel.locator(".pr-trial")).toHaveCount(4,{timeout:30000});
  await expect(panel.locator(".pr-trial").nth(3)).toContainText("25 combinations");
  await button("Try Stop at 4 shared").click();
  await expect(panel.locator("table").getByRole("row").last()).toContainText("Count");
  await button("Edit counter").click();
  await shot("combined",".pr-counter-inputs");
  await button("Remove west.grant_language").click();
  await button("Test counter").click();
  await expect(ui.locator(".pr-status")).toHaveText("No guarantee");
  await button("Try Stop at 4 per lab").click();
  await expect(panel.locator("table").getByRole("row").nth(2).getByRole("cell")).toHaveText(["1","2","3","4"]);
  await expect(panel.locator("table").getByRole("row").nth(3).getByRole("cell")).toHaveText(["0","0","0","0"]);
  await expect(ui.locator(".pr-gate")).toContainText("6 required scenarios passed · 156 fired, 0 blocked");
  await shot("separate",".pr-memory");
  const report=await proof();
  expect(report.counter).toEqual({definition:"lab",event:"grant_language",mode:"saturate",values:5});
  expect(report.memory.minimum).toBe(4);
  expect(report.candidate.definitions[1].protocol.counter.id).toBe("event_count");
  expect(report.candidate.definitions[0].protocol.counter).toBeUndefined();
  await button("Review checks").click();
  await button("Apply to draft").click();
  await expect(studio).toContainText("15/15 rules passed");
  await expect(studio).toContainText("850 of 2,090,188,800");
});
