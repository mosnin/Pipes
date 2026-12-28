import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";

async function open(page:Page,width:number,example="supply") {
  const errors:string[]=[];
  page.setDefaultTimeout(19000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/"))errors.push(req.url());});
  await page.setViewportSize({width,height:width<600?844:1000});
  await page.addInitScript((theme)=>localStorage.setItem("theme",theme),width===1280?"light":"dark");
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example="+example+"&view=response",
    {timeout:80000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:65000});
  const by=(name:string)=>ui.getByRole("button",{name,exact:true});
  async function shot(label:string) {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    const root=ui.locator(".rp");
    if(await root.count()) expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/response-"+label+"-"+width+".png",animations:"disabled"});
  }
  return {ui,by,shot,facts:ui.locator(".rp-factsline")};
}

for (const width of [1440,390]) test("tracks a signed shock across nested sites at "+width,async({page})=>{
  test.setTimeout(119000);
  const {ui,by,shot,facts}=await open(page,width);
  const cursor=ui.getByLabel("Response time");
  // The view can paint before its simulation worker has supplied the
  // numerical assertions. Keep the same values on slow and busy machines.
  await expect(facts).toContainText("6.784×",{timeout:30000});
  await expect(facts).toContainText("4.775 day");
  await expect(facts).toContainText("12.975 day");
  await expect(ui.locator(".rp-callout")).toContainText("2 runs missed");
  await shot("propagation");
  await by("Mix −").click();
  await by("Inspect sourcing.supplier.orders").click();
  await expect(cursor).toHaveAttribute("aria-valuetext",/^4.875 day/);
  await expect(ui.locator(".rp-layout aside")).toContainText("-64.062 item");
  await by("End").click();
  await expect(cursor).toHaveAttribute("aria-valuetext",/^16 day/);
  await cursor.press("ArrowLeft");
  await expect(cursor).toHaveAttribute("aria-valuetext",/^15.975 day/);
  await by("Recovery").click();
  await expect(cursor).toHaveAttribute("aria-valuetext",/^12.975 day/);
  await by("Fixed mix").click();
  await by("Coupling").click();
  await by("Local peak").click();
  const instant=ui.locator(".rp-matrix tbody tr").last().locator("td").first();
  await expect(instant).toHaveText("5.996");
  await ui.getByLabel("Matrix time").press("Home");
  await expect(instant).toHaveText("0");
  await by("Local peak").click();
  await shot("coupling");
  await by("Whole window").click();
  await expect(ui.locator(".rp-spectrum > div")).toHaveCount(4);
  await by("Review checks").click();
  await by("Exceptions only").click();
  await expect(ui.locator(".rp-record tbody tr")).toHaveCount(2);
  await expect(ui.locator(".rp-record")).toContainText("Highest supplier backlog");
  await shot("review");
  await by("Files").click();
  const download=async(label:string)=>{
    const [file]=await Promise.all([page.waitForEvent("download"),by(label).click()]);
    return readFile(await file.path(),"utf8");
  };
  const replay=JSON.parse(await download("Export replay"));
  expect(replay).toMatchObject({format:"fabric1.response.v1",spec:{at:2,limit:2,dwell:1}});
  expect(replay.id).toMatch(/^fr_[a-f0-9]{64}$/);
  const csv=await download("Download CSV");
  expect(csv.trim().split("\r\n")).toHaveLength(562);
  expect(csv).toContain("minus_change.sourcing.supplier.orders");
  const upload=(file:object)=>ui.getByLabel("Choose response file").setInputFiles({
    name:"test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(file))});
  await upload({...replay,spec:{...replay.spec,at:3}});
  await expect(ui.getByRole("alert")).toContainText("settings changed");
  await upload({...replay,expected:"b".repeat(64)});
  await expect(ui.getByRole("alert")).toContainText("result differs",{timeout:30000});
  await by("Files").click();
  await upload(replay);
  await expect(ui.locator(".rp-confirm")).toContainText("Replay matched",{timeout:30000});
  await shot("replay");
});

for(const width of [1280,320]) test("challenges a hidden mix and replaces the missing signal at "+width, async({page})=>{
  test.setTimeout(123000);
  const {ui,by,shot,facts}=await open(page,width);
  const box=(label:string)=>ui.getByLabel(label,{exact:true});
  await by("Edit test").click();
  await box("Shock time (day)").fill("2.103");
  await expect(by("Run test")).toBeDisabled();
  await expect(ui.getByRole("alert")).toContainText("model sample");
  await box("Shock time (day)").fill("3");
  for (const i of [4,3,2]) await by("Remove signal "+i).click();
  await by("Least visible").click();
  await by("Run test").click();
  await expect(facts).toContainText("1 / 4");
  await expect(ui.locator(".rp-callout")).toContainText("Some directions are hidden");
  await expect(ui.locator(".rp-layout aside")).toContainText("Least visible");
  await expect(facts).toContainText("Inside throughout");
  await shot("hidden");
  await by("Edit test").click();
  await by("Remove source 4").click();
  await by("Add source").click();
  await by("Match sources").click();
  await by("Add override").click();
  await expect(box("Parameter 1")).toBeVisible();
  await by("Custom mix").click();
  for (const i of [1,2,3,4]) await box("Weight S"+i).fill("0");
  await expect(by("Run test")).toBeDisabled();
  await box("Weight S1").fill("3");
  await box("Weight S2").fill("-4");
  await box("Recovery band").fill("");
  await box("Recovery band").pressSequentially("0.25");
  await expect(box("Recovery band")).toHaveValue("0.25");
  await box("Weight S1").scrollIntoViewIfNeeded();
  await shot("custom");
  await by("Run test").click();
  await expect(facts).toContainText("4 / 4");
  await expect(ui.locator(".rp-layout aside")).toContainText("Custom mix");
  await by("Mix +").click();
  await expect(ui.locator(".rp-layout aside")).toContainText("+6 item");
  await expect(ui.locator(".rp-layout aside")).toContainText("-8 item");
  await by("Edit test").click();
  await by("Reset").click();
  await expect(box("Shock time (day)")).toHaveValue("2");
  await by("Cancel").click();
  await expect(ui.locator(".rp-layout aside")).toContainText("Custom mix");
  await by("Feedback loops").click();
  await by("Shock response").click();
  await expect(ui.locator(".rp-layout aside")).toContainText("Custom mix");
  await shot("restored");
});

test("keeps continuous shocks separate from static component failures", async({page})=>{
  const {ui,by,shot}=await open(page,780,"inference");
  await expect(ui).toContainText("no continuous stocks");
  await shot("static");
  await ui.locator(".rp").getByRole("button",{name:"Reliability"}).click();
  await expect(ui.locator(".rp")).toHaveCount(0);
});

test("runs a perturbation against the selected controller scenario", async({page})=>{
  test.setTimeout(145000);
  const {ui,by,shot,facts}=await open(page,1280,"regulated");
  await expect(facts).toBeVisible({timeout:55000});
  await by("Edit test").click();
  await ui.getByLabel("Controller scenario",{exact:true}).click();
  await page.getByText("Restart after a thermal trip",{exact:true}).last().click();
  await by("Run test").click();
  await expect(facts).toBeVisible({timeout:55000});
  await expect(ui.locator(".rp .st-header")).toContainText("thermal");
  await by("Review").click();
  await expect(ui.locator(".rp-record tbody tr").first()).toContainText("Baseline");
  await shot("controller");
});
