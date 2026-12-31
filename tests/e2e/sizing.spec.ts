import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("inspects a nested allocation and confirms it on independent queues at "+width,async({page})=>{
  test.setTimeout(171000);
  page.setDefaultTimeout(25000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?935:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=regions&view=sizing",{timeout:80000,waitUntil:"domcontentloaded"});
  const ui=page.locator(".studio"),app=ui.locator(".sz");
  const by=(name:string)=>app.getByRole("button",{name,exact:true});
  const shot=async(label:string)=>{
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/sizing-"+width+"-"+label+".png",animations:"disabled"});
    expect(await app.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBeTruthy();
  };
  await expect(app.locator(".sz-facts strong")).toHaveText(["18,446,744,073,709,551,616","3,844,496,948,949,796,617","52","12"],{timeout:77500});
  const rank=app.locator(".sz-rank code");
  await expect(rank).toHaveText("6149196531285513642");
  await expect(app.locator("[data-stat=power]")).toHaveText("41,900 / 50,000 W");
  await expect(app.locator('[data-stat="Configurations"]')).toBeVisible();
  expect(await app.locator(".sz-facts strong").evaluateAll(nodes=>nodes.every(n=>{
    const range=document.createRange();range.selectNodeContents(n);return range.getClientRects().length===1;
  }))).toBe(true);
  await expect(app.locator(".sz-summary")).toContainText("313,600 configurations");
  await shot("allocation");
  if(width===390||width===1440){
    const menu=by("All evaluation tools");
    const rail=app.getByRole("navigation",{name:"Evaluation tools"}).getByRole("button");
    const tools=[...await rail.allTextContents(),"Contributions","Transition"];
    expect(tools.length).toBe(new Set(tools).size);
    await menu.focus();
    await menu.press("Enter");
    const entries=page.getByRole("menuitem");
    await expect(entries).toHaveCount(tools.length);
    expect((await entries.locator(".st-tool-name").allTextContents()).sort()).toEqual(tools.sort());
    await expect(page.getByRole("menuitem",{name:"Contributions Explain change",exact:true})).toBeVisible();
    await expect(page.getByRole("menuitem",{name:"Transition Plan changes",exact:true})).toBeVisible();
    await expect(page.getByRole("menuitem",{name:/Coordinate controls/})).toBeVisible();
    await expect(page.getByRole("menuitem",{name:/Design a measurement policy/})).toBeVisible();
    await expect(page.getByRole("menuitem",{name:/Allocate shared limits/})).toBeVisible();
    await shot("menu");
    await page.keyboard.press("End");
    await expect(page.getByRole("menuitem").last()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
  }
  if(process.env.FABRIC1_SCREENSHOTS){
    const facts=await app.evaluate(n=>Array.from(n.querySelectorAll("[data-stat]")).map(el=>({
      id:el.getAttribute("data-stat"),value:el.textContent
    })));
    await (await import("node:fs/promises")).writeFile(process.env.FABRIC1_SCREENSHOTS+"/sizing-facts-"+width+".json",JSON.stringify(facts));
  }
  await by("Expand East").click();
  await expect(by("Inspect east.unit8")).toBeVisible();
  await shot("east");
  await by("Collapse all").click();
  await by("Sweep choice").click();
  await expect(rank).toHaveText("14129926622496892199");
  await expect(app.locator(".sz-issues button")).toHaveCount(3);
  await expect(by("Compare")).toBeDisabled();
  await shot("prior");
  await by("Lowest cost").click();
  await by("Limits").click();
  const limit=app.getByLabel("Maximum (W)");
  await limit.fill("43000");
  await expect(app.locator("[data-feasible]")).toHaveText("11,745,225,850,176");
  await by("Tightest feasible").click();
  await expect(limit).toHaveValue("41900");
  await expect(app.locator("[data-feasible]")).toHaveText("313,600");
  await shot("threshold");
  if(width===1440){
    await limit.fill("41000");
    await expect(app.locator("[data-feasible]")).toHaveText("0");
    await by("Recalculate").click();
    await expect(app.locator('[data-stat="Feasible"]')).toHaveText("0",{timeout:35000});
    await expect(app.locator(".sz-summary")).toContainText("No configuration passes");
    await shot("impossible");
    await by("Rules").click();
    await app.getByLabel("Root power max").fill("50000");
    await by("Apply rules").click();
    await expect(rank).toHaveText("6149196531285513642",{timeout:36000});
  }
  await by("Cost trade-offs").click();
  const choices=app.locator("button.sz-trade-row");
  await expect(choices).toHaveCount(12);
  if(process.env.FABRIC1_SCREENSHOTS){
    const rows=await choices.evaluateAll(buttons=>buttons.map(r=>Array.from(r.children).map(x=>x.textContent?.trim())));
    await (await import("node:fs/promises")).writeFile(process.env.FABRIC1_SCREENSHOTS+"/sizing-costs-"+width+".json",JSON.stringify(rows));
  }
  await choices.nth(1).click();
  await expect(rank).toHaveText("6150322431192618410");
  await expect(app.locator("[data-stat=cost]")).toHaveText("56");
  await shot("cost");
  await by("Lowest cost").click();
  await by("Compare").click();
  if(width===1440){
    await by("Screen only (16)").click();
    await expect(app.locator("[data-result]")).toHaveText("Screening complete",{timeout:39000});
    const download=page.waitForEvent("download");
    await by("Export").click();
    const data=JSON.parse(await (await import("node:fs/promises")).readFile(await (await download).path(),"utf8"));
    expect(data.current.rank).toBe("6149196531285513642");
    expect(data.summary.optimal).toBe("313600");
  }
  await by("Verify rank (24)").click();
  await expect(app.locator("[data-result]")).toHaveText("Confirmed",{timeout:48000});
  await expect(app.locator(".sz-case")).toHaveCount(7);
  await expect(app.locator(".sz-case").last()).toContainText("0.425");
  await shot("verified");
  await by("Open experiment").click();
  await expect(ui.locator(".arch")).toBeVisible();
  expect(errors).toEqual([]);
});
