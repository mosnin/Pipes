import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("separates stopped dispatch, fallback work and recovery at "+width,async({page})=>{
  test.setTimeout(160000);
  page.setDefaultTimeout(18000);
  const dir=process.env.FABRIC1_SCREENSHOTS;
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1024?920:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/monitor?tab=service",{timeout:85000,waitUntil:"domcontentloaded"});
  const bench=page.locator(".gd-bench");
  const stage=bench.locator(".gd-stage");
  const status=bench.locator(".gd-status");
  const inspect=bench.locator(".gd-inspect");
  const by=(name:string)=>bench.getByRole("button",{name,exact:true});
  const logs:string[][]=[];
  async function pick(name:string,value:string){
    await page.getByLabel(name,{exact:true}).click();
    await page.getByRole("menuitemradio",{name:value,exact:true}).click();
  }
  async function snapshot(name:string){
    await expect(stage).toHaveCount(3);
    const v=await stage.evaluateAll(rows=>rows.flatMap(n=>Array.from(n.children).slice(1,4).map(x=>x.textContent??"")));
    logs.push([...v,...await inspect.locator("dd").allInnerTexts()]);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    expect(await bench.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
    await stage.nth(1).evaluate(n=>n.scrollIntoView({block:"center"}));
    if(dir)await page.screenshot({path:dir+"/guard-"+width+"-"+name+".png",animations:"disabled"});
    expect(errors).toEqual([]);
  }
  await expect(bench).toBeVisible({timeout:65000});
  await expect(status).toContainText("0 service errors");
  await expect(status).toContainText("Begin threshold reached");
  await expect(inspect.locator("dd")).toHaveText(["32","8","0"]);
  await snapshot("loss");
  // Move straight to the next selector during the first one's exit.
  // A delayed focus restore must never dismiss the new menu.
  const first=page.getByLabel("Interrupt at",{exact:true});
  const second=page.getByLabel("Access change",{exact:true});
  await first.focus();
  await first.press("Enter");
  await expect(page.getByRole("menuitemradio",{name:"Claim",exact:true})).toBeVisible();
  await page.evaluate(()=>{
    document.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')!.click();
    document.querySelector<HTMLElement>('[aria-label="Access change"]')!.dispatchEvent(
      new PointerEvent("pointerdown",{bubbles:true,button:0,pointerType:"mouse"}));
  });
  await expect(page.getByRole("menuitemradio",{name:"Claim",exact:true})).toHaveCount(0);
  // Radix restores focus on a timer after the old panel has gone.
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0))));
  await expect(second).toHaveAttribute("aria-expanded","true");
  await page.keyboard.press("Escape");
  await expect(second).toBeFocused();
  await pick("Interrupt at","Claim");
  await pick("Access change","Check failed");
  await pick("Projects affected","24 of 40");
  await bench.getByRole("switch",{name:"Offer an independent archive task"}).click();
  await by("Run interval").click();
  await expect(inspect.locator("dd")).toHaveText(["16","0","24","24"]);
  await expect(inspect).toContainText("Access was uncertain");
  await expect(status).toContainText("Begin recovery unverified");
  await snapshot("fallback");
  await by("Restore access").click();
  await expect(status).toContainText("Recovered");
  await expect(inspect.locator("dd")).toHaveText(["40","0","0","0"]);
  await snapshot("clear");
  await pick("Interrupt at","Renew");
  await pick("Projects affected","4 of 40");
  await by("Run interval").click();
  await expect(status).toContainText("Renew threshold reached");
  await expect(inspect.locator("dd")).toHaveText(["36","0","4"]);
  await snapshot("renew");
  await bench.getByRole("button",{name:/Interval 3/}).click();
  await expect(inspect.locator("dd")).toHaveText(["16","0","24","24"]);
  const [file]=await Promise.all([page.waitForEvent("download"),by("Export counts").click()]);
  const text=await readFile(await file.path(),"utf8");
  expect(JSON.parse(text)).toMatchObject({schema:"fabric1.guarded-dispatch.v1",basis:"sample",counts:{
    claim:{commands:40,unverified:24,diverted:24,stopped:0},begin:{commands:16},renew:{commands:16}
  },external_action_authorized:false});
  expect(text).not.toMatch(/actor|token|gmail|projectId|workspaceId|userId|reviewer|toolkit/);
  await by("Inspect Begin").click();
  await expect(inspect).toContainText("Every checked start");
  await by("Reset example").click();
  await expect(bench.locator(".gd-history button")).toHaveCount(2);
  await expect(inspect.locator("dd")).toHaveText(["32","8","0"]);
  if(dir)await writeFile(dir+"/guard-"+width+".json",JSON.stringify(logs));
  expect(errors).toEqual([]);
});
