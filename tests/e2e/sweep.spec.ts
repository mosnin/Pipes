import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("screens an exact design space across workers, freezes and confirms at "+width,async({page})=>{
  test.setTimeout(160000);
  page.setDefaultTimeout(18000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?935:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=crane&view=sweep",{timeout:80000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio"),app=ui.locator(".sw");
  const by=(name:string)=>app.getByRole("button",{name,exact:true});
  const shot=async(label:string)=>{
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(await app.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBeTruthy();
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/sweep-"+width+"-"+label+".png",animations:"disabled"});
  };
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:65000});
  const stats=app.locator(".arch-counts strong"),cells=app.locator(".sw-cell"),detail=app.locator(".sw-detail");
  await expect(stats).toHaveText(["153","13","12","764"]);
  await expect(cells).toHaveCount(153);
  await shot("setup");
  await app.locator('[data-rank="0"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(detail).toContainText("90");
  if(width<450){
    await by("Later columns").click();
    await expect(by("Earlier columns")).toBeEnabled();
  }
  await app.locator('[data-rank="94"]').click();
  await expect(detail).toContainText("70 N drive");
  await expect(detail).toContainText("120");
  if(width===1440){
    await by("Conditions").click();
    await app.getByLabel("Cost ceiling").fill("6");
    await by("Use conditions").click();
    await expect(stats.first()).toHaveText("136");
    await by("Conditions").click();
    await app.getByLabel("Cost ceiling").fill("8");
    await by("Use conditions").click();
    await expect(stats.first()).toHaveText("153");
  }
  if(width!==390){
    await by("Reduce repeats").click();
    await expect(stats).toHaveText(["153","5","12","732"]);
    await by("Run this group").click();
    await expect(stats.nth(1)).toHaveText("1 / 5",{timeout:60000});
    await shot("held");
    await by("Resume search").click();
  }else{
    await by("Start search").click();
    await by("Pause").click();
    await expect(by("Resume search")).toBeVisible();
    await by("Resume search").click();
  }
  await expect(by("Freeze shortlist")).toBeVisible({timeout:85000});
  await by("Freeze shortlist").click();
  await expect(by("Verify shortlist")).toBeVisible();
  await expect(stats.nth(2)).toHaveText("9");
  await expect(cells.first()).toBeVisible();
  await expect(app.locator('[data-state="Disagreement"]')).toHaveCount(0);
  await expect(app.locator('[data-chosen="true"]')).toHaveAttribute("data-rank","94");
  await expect(detail).toContainText("Rank 94");
  await app.locator(".sw-matrix").evaluate(n=>n.scrollIntoView({block:"start"}));
  await shot("matrix");
  await by("Frontier").click();
  await expect(app.locator("button.sw-columns")).toHaveCount(2);
  await by("Inspect rank 145").click();
  await expect(detail).toContainText("110 N drive");
  await by("Rankings").click();
  await app.getByLabel("Find rank").fill("0");
  await by("Inspect rank 0").click();
  await by("Replay rank").click();
  await expect(detail).toContainText("Replay matched");
  await expect(detail).toContainText("Time steps agree");
  await expect(detail.locator(".sw-reading[data-failed=true]").first()).toBeVisible();
  await detail.locator(".sw-review").evaluate(n=>n.scrollIntoView({block:"center"}));
  await shot("replay");
  await by("Verify shortlist").click();
  await expect(by("Open experiment")).toBeVisible({timeout:50000});
  await expect(app).toContainText("Confirmed in simulation");
  await shot("confirmed");
  await by("Open experiment").click();
  await expect(ui.locator(".jd-motion")).toBeVisible();
  await expect(ui.locator(".arch-detail")).toContainText("120");
  expect(errors).toEqual([]);
});
