import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("selects a reference and exports numeric comparisons for a checked MLflow tree at "+width,async({page})=>{
  test.setTimeout(190000);
  page.setDefaultTimeout(31000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const url=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=inference&view=reliability&panel=repairs&report=";
  await page.goto(url+"tracking",{waitUntil:"domcontentloaded",timeout:85000});
  const panel=page.locator(".fob-track");
  const all=page.locator(".frr-board");
  const go=(name:string)=>all.getByRole("button",{name,exact:true}).click();
  const download=async(name:string)=>{
    const completion=page.waitForEvent("download");
    await go(name);
    const file=await completion;
    const raw=await readFile(await file.path(),"utf8");
    expect(raw).not.toMatch(/f(oc|rp|rq|ce|cl)_|fs_|inference|router|responsive/i);
    const packet=JSON.parse(raw);
    expect(packet.format).toBe("fabric1.repair-metrics.v1");
    expect(packet.external_action_authorized).toBe(false);
    return packet;
  };
  const shot=async(label:string,root=panel)=>{
    await root.evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toEqual(width);
    const wide=await root.locator(".frr-line,.fob-ribbon,ol,li,li>div,.st-actions,p")
      .evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.tagName,n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/tracking-"+width+"-"+label+".png",animations:"disabled"});
  };
  const read=()=>panel.locator("li").evaluateAll(nodes=>nodes.map(li=>({
    text:Array.from(li.querySelectorAll("strong,small"),x=>x.textContent),
    width:li.querySelector<HTMLElement>(".fob-bar i")!.style.width,
    limit:li.querySelector<HTMLElement>(".fob-bar b")!.style.left
  })));
  await expect(panel).toBeVisible({timeout:75000});
  await expect(panel).toContainText("25.06%");
  const opening=await read();
  await shot("first");
  await go("Test one more crew");
  await expect(panel).toContainText("-8.57 pp");
  await expect(panel).toContainText("Lower");
  const comparison=await read(),first=await download("Export comparison");
  expect(first.rows.map((x:{crews:number})=>x.crews)).toEqual([1,2]);
  await shot("compare");
  await go("Make case 2 reference");
  await expect(panel).toContainText("+8.57 pp");
  const reversed=await read(),second=await download("Export comparison");
  expect(second.rows).toEqual(first.rows.slice().reverse());
  await shot("swap");
  await go("Exclude case 2");
  const reduced=await download("Export comparison");
  expect(reduced.rows).toEqual(second.rows.slice(0,1));
  await go("Restore all");
  await all.getByLabel("Budget, min",{exact:true}).fill("480");
  await expect(panel.locator("li")).toHaveCount(2);
  const end=await read();
  await shot("end");
  await page.goto(url+"rates",{waitUntil:"domcontentloaded"});
  await page.reload({waitUntil:"domcontentloaded"});
  await expect(page.locator(".fcr-context")).toContainText("Stable example");
  await go("Files");
  const rates=await download("Export metrics");
  expect(rates.changes).toBe(3063);
  expect(rates.coverage).toBe(.95);
  await shot("rates",page.locator(".fcr-export"));
  await go("Changed example");
  await expect(page.locator(".fcr-context")).toContainText("Changed example");
  await go("Files");
  const drift=await download("Export metrics");
  expect(drift.fit).toEqual(rates.fit);
  expect(drift.test).not.toEqual(rates.test);
  if(process.env.FABRIC1_SCREENSHOTS){
    await writeFile(process.env.FABRIC1_SCREENSHOTS+"/tracking-"+width+".json",
      JSON.stringify({opening,comparison,first,second,reversed,reduced,end,rates,drift}));
  }
  expect(errors).toEqual([]);
});
