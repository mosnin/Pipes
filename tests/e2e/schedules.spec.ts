import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function workspace(page:Page,width:number,query="example=bursts&view=schedules") {
  const errors:string[]=[];
  test.setTimeout(120000);
  page.setDefaultTimeout(24000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/")) errors.push("unexpected API request");});
  await page.setViewportSize({width,height:width>800?940:844});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?"+query,{timeout:70000});
  const ui=page.locator(".studio"),board=ui.locator(".sg");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:60000});
  const button=(name:string)=>ui.getByRole("button",{name,exact:true});
  const shot=async(key:string,selector:string)=>{
    await ui.locator(selector).first().evaluate(s=>s.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(resolve));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await board.locator(".sg-stream,.sg-score,.sg-orders,.sg-grid,.sg-step,.sg-prefix,.sg-table,.sg-scoreline,.sg-branch,.sg-fields,.sg-forks,.sg-lines,.sg-retain,.sg-filters,.sg-settings,.sg-main,.st-header,.sg-counter,.pr-order,.pr-choose")
      .evaluateAll(rows=>rows.filter(r=>r.clientWidth && r.scrollWidth>r.clientWidth+2).map(r=>r.className));
    expect(wide).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/schedules-"+key+"-"+width+".png",animations:"disabled"
    });
  };
  const download=async(name:string)=>{
    const pending=page.waitForEvent("download");
    await button(name).click();
    return JSON.parse(await readFile(await (await pending).path(),"utf8"));
  };
  return {button,ui,board,shot,download};
}

for(const width of [1440,390,320]) test("challenges both service designs, explains a guard and adds the miss to the source at "+width,async({page})=>{
  const {button,board,shot,download}=await workspace(page,width);
  await shot("plan",".sg-plan");
  await button("Policies").click();
  await board.getByText("Reference order · 6 goals",{exact:true}).click();
  await shot("order",".pr-editor");
  const saved=await download("Plan JSON");
  expect(saved.schedules.reference.counter.definition).toBe("lab");
  await button("Run 64 schedules").click();
  await expect(board.locator(".sg-score")).toContainText("45 gains",{timeout:60000});
  await expect(board.locator(".sg-score")).toContainText("19 / 64");
  await shot("scores",".sg-score");
  await button("Next turn B").click();
  await expect(board.locator(".sg-grid button")).toHaveCount(32);
  await button("Gain 26").click();
  await expect(board.locator(".sg-grid button")).toHaveCount(26);
  await shot("branch",".sg-grid");
  await button("Order 1 · BAAAAA · Gain").click();
  await button("Replay Reference").click();
  await expect(board.locator(".sg-replayed")).toContainText("service_cycle = wait_3");
  await expect(board.locator(".sg-lines button[aria-pressed=true]")).toContainText("west.grant_vision");
  await shot("trace",".sg-replayed");
  await board.getByText("Keep this order",{exact:true}).click();
  await board.getByLabel("New scenario ID").fill("solo");
  await button("Require in next test").click();
  await expect(page.getByText("Choose an unused scenario ID.",{exact:true}).first()).toBeVisible();
  await board.getByLabel("New scenario ID").fill("order_1");
  await button("Require in next test").click();
  await expect(board.locator(".sg-plan")).toContainText("7 design requirements");
  await expect(board.locator(".sg-plan")).toContainText("independent validation");
  await button("Run 64 schedules").click();
  await expect(board.locator(".sg-score")).toContainText("19 → 40",{timeout:60000});
  await expect(board.locator(".sg-score")).toContainText("24 → 36");
  await expect(board.locator(".sg-score")).toContainText("1 repeated requirement");
  await shot("rerun",".sg-score");
  await button("Record or export").click();
  const evidence=await download("Study · 128 runs");
  expect(evidence).toMatchObject({format:"fabric1.evidence.v8",confirmed:false,schedules:{orders:64,overlap:[1]}});
  expect(JSON.stringify(evidence)).not.toContain("west.grant");
});

for(const width of [1440,390]) test("fixes a branch, checks two clocks and commissions a review at "+width,async({page})=>{
  const {ui,board,shot,button,download}=await workspace(page,width);
  await button("Simulation step").press("Enter");
  await page.getByRole("menuitemradio",{name:"Original and half-step",exact:true}).click();
  await expect(board.getByRole("alert")).toContainText("256 trials");
  await button("Append B").click();
  await expect(board.locator(".st-header")).toContainText("128 simulations");
  await button("Run 32 schedules").click();
  await expect(board.locator(".sg-score")).toContainText("26 gains",{timeout:60000});
  await expect(board.locator(".sg-score")).toContainText("Confirmed on these tests");
  await button("Half-step").click();
  await button("Replay Reference").click();
  await expect(board.locator(".sg-replayed")).toContainText("18 attempts");
  await shot("paired",".sg-replayed");
  await button("Record or export").click();
  const packet=await download("Study · 128 runs");
  expect(packet).toMatchObject({confirmed:true,schedules:{finer:true,prefix:[1]}});
  await button("Save system first").click();
  await button("Record experiment").click();
  await button("Recheck results").click();
  await expect(ui).toContainText("Matched 128 cases");
  await shot("receipt",".st-two");
  await button("Create review system").click();
  await expect(page.getByRole("region",{name:"Review evidence"})).toContainText("Confirmed");
  await expect(page.locator("body")).toContainText("Reconstruct the schedule family");
  await expect(page.locator("body")).toContainText("Challenge the service guarantee");
  await expect(page.getByRole("button",{name:"Start project",exact:true})).toHaveCount(0);
});

test("opens a candidate from the service design and keeps the source distinct",async({page})=>{
  const {board,button,shot}=await workspace(page,1280,"example=bursts&view=states&panel=progress&cycle=alternate&preference=direct&required=handover,west,solo,ten,twelve,mirror&counter=grant_language,saturate,5,lab");
  await button("Test schedules").click();
  await expect(board.locator(".sg-plan")).toContainText("Original system");
  await expect(board.locator(".sg-plan")).toContainText("Short returns · per lab");
  await button("Run 64 schedules").click();
  await expect(board.locator(".sg-score")).toContainText("45 losses",{timeout:60000});
  await button("Edit plan").click();
  await button("JSON").click();
  await board.getByLabel("Schedule JSON").fill('{"schedules":{}}');
  await button("Load plan").click();
  await expect(page.locator(".st-notice").first()).toContainText("schedules.lanes");
  await button("Back to results").click();
  await shot("loss",".sg-score");
});

for(const width of [1440,390,320]) test("separates electrical demand, thermal load and protocol results at "+width,async({page})=>{
  const {board,button,shot,download}=await workspace(page,width,"example=shifts&view=schedules");
  await button("Run 16 schedules").click();
  await expect(board.locator(".sg-score")).toContainText("8 / 16",{timeout:50000});
  await expect(board.locator(".sg-score")).toContainText("4 / 4");
  await button("Replay Candidate").click();
  await expect(board.locator(".sg-graph")).toContainText("882.13 J");
  await expect(board.locator(".sg-graph")).toContainText("650 J");
  await shot("peak",".sg-reading");
  await board.getByRole("slider",{name:"Replay time"}).press("Home");
  await expect(board.locator(".sg-graph")).toContainText("0 J at 0 s");
  await button("Go to reading").click();
  await button("Order 5 · BABA · Pass").click();
  await button("Replay Candidate").click();
  await expect(board.locator(".sg-replayed")).toContainText("1 / 1 measurement checks");
  await shot("cool",".sg-reading");
  await button("Record or export").click();
  const data=await download("Study · 64 runs");
  expect(data).toMatchObject({format:"fabric1.evidence.v7",timing:{base:"fabric1.evidence.v8"},confirmed:false});
  expect(data.schedules.designs[1]).toMatchObject({verified:true,passes:8,misses:0});
});
