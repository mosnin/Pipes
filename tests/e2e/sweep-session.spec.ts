import {expect,test} from "@playwright/test";

test("shares search progress across two workstations and reopens the recorded winner",async({page,context,baseURL})=>{
  test.skip(!process.env.FABRIC1_DISPOSABLE||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL??""),"Disposable local workspace only.");
  test.setTimeout(240000);
  await context.addInitScript(()=>{localStorage.setItem("pipes.intros","off");localStorage.setItem("theme","dark");});
  const other=await context.newPage();
  const errors:string[]=[];
  for(const p of [page,other]){
    p.setDefaultTimeout(35000);
    p.on("pageerror",e=>errors.push(e.message));
    p.on("response",r=>{if(r.status()>=400&&r.url().includes("/api/studio"))errors.push(String(r.status())+" "+r.url());});
  }
  await page.setViewportSize({width:1440,height:948});
  await other.setViewportSize({width:390,height:834});
  await page.goto("/studio?example=crane&view=sweep",{waitUntil:"domcontentloaded",timeout:90000});
  const app=page.locator(".sw"),monitor=other.locator(".sw");
  const button=(name:string)=>app.getByRole("button",{name,exact:true});
  const shot=async(label:string)=>{
    expect(errors).toEqual([]);
    await page.bringToFront();
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/session-"+label+".png"});
  };
  const cross=await page.request.post("/api/studio/sweep",{headers:{origin:"https://outside.example"},data:{}});
  expect(cross.status()).toBe(403);
  await expect(button("Save for search")).toBeEnabled({timeout:90000});
  await button("Reduce repeats").click();
  await expect(app.locator(".sw-counts strong").last()).toHaveText("732");
  await button("Save for search").click();
  await expect(button("Start workspace search")).toBeEnabled();
  await button("Start workspace search").click();
  await expect(button("Run next group")).toBeEnabled();
  const link=await app.getByRole("link",{name:"Permalink"}).getAttribute("href");
  expect(link).toMatch(/^\/studio\?sweep=sw_[0-9a-f]{40}$/);
  await other.goto(link!,{waitUntil:"domcontentloaded"});
  const progress=monitor.locator(".sw-counts strong").nth(1);
  await expect(progress).toHaveText("0 / 5");
  await button("Run next group").click();
  await expect(progress).toHaveText("1 / 5",{timeout:28000});
  await button("Pause").click();
  await expect(button("Resume")).toBeEnabled();
  await expect(monitor.locator(".st-header")).toContainText("paused",{timeout:28000});
  await shot("paused");
  await button("Resume").click();
  for(let i=2;i<=5;i++){
    await button("Run next group").click();
    await expect(app.locator(".sw-counts strong").nth(1)).toHaveText(i+" / 5");
  }
  await button("Freeze shortlist").click();
  await expect(button("Verify shortlist")).toBeEnabled();
  await expect(app.locator(".sw-detail")).toContainText("Rank 94");
  await button("Verify shortlist").click();
  await expect(button("Open experiment")).toBeEnabled();
  await shot("finished");
  await expect(monitor).toContainText("Confirmed in simulation",{timeout:32000});
  await other.reload({waitUntil:"domcontentloaded"});
  await expect(monitor.locator(".sw-detail")).toContainText("Rank 94");
  await button("Open experiment").click();
  await expect(page.locator(".jd-motion")).toBeVisible();
  // Request the identical calculation again. It should reconnect to the
  // finished search without reserving another set of groups.
  await page.goto("/studio?example=crane&view=sweep",{waitUntil:"domcontentloaded",timeout:90000});
  await button("Reduce repeats").click();
  await button("Save for search").click();
  await button("Start workspace search").click();
  await expect(app.getByRole("link",{name:"Permalink"})).toHaveAttribute("href",link!);
  await expect(app.locator(".sw-counts strong").nth(1)).toHaveText("5 / 5");
  await expect(app.locator(".sw-detail")).toContainText("Rank 94");
  await expect(button("Run next group")).toHaveCount(0);
  await expect(button("Open experiment")).toBeEnabled();
  expect(errors).toEqual([]);
});
