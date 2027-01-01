import {readFile,writeFile} from "node:fs/promises";
import {test,expect,type Locator} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("examines outage tails at multiple budgets and independently verifies the export at "+width,async({page})=>{
  test.setTimeout(180000);
  page.setDefaultTimeout(25000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=inference&view=reliability&panel=repairs&report=outage",
    {waitUntil:"domcontentloaded",timeout:85000});
  const root=page.locator(".fob");
  const button=(name:string,within=root)=>within.getByRole("button",{name,exact:true});
  const go=(s:string)=>button(s).click();
  const shot=async (label:string,part?:Locator)=>{
    if(part)await part.evaluate(n=>n.scrollIntoView({block:"center"}));
    else await page.locator(".rf-reliability").evaluate(n=>n.scrollTop=0);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/outage-"+width+"-"+label+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await root.locator(".fob-setup,.frr-plot,.frr-pane,.fob-fields,.frr-line,.frr-range,.frr-key,.fob-list,.fob-history,.fob-checks,.fob-ref,.fob-stats")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(errors).toEqual([]);
  };
  const read=(sel:string)=>root.locator(sel).evaluateAll(ns=>ns.map(n=>n.textContent?.trim()));
  const download=async(name:string)=>{
    const done=page.waitForEvent("download");
    await go(name);
    return JSON.parse(await readFile(await (await done).path(),"utf8"));
  };
  const load=async(value:object)=>{
    await root.locator('input[type="file"]').setInputFiles({name:"curve.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  };
  const values=()=>read("[data-risk]");
  const chosen=root.locator('[data-risk="chosen"]');
  const pane=root.locator(".frr-plot");
  const budget=root.getByLabel("Budget, min",{exact:true});
  const limit=root.getByLabel("Risk limit, %",{exact:true});
  const plot=async()=>{
    const graph=pane.locator("svg");
    const series=(id:string)=>graph.locator('[data-series="'+id+'"]').getAttribute("points");
    const labels=await graph.locator("xpath=..").locator(".frr-hours>span").evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));
    expect(Math.max(...labels)).toBeLessThan(21);
    return {top:await graph.getAttribute("data-top"),horizon:await graph.getAttribute("data-horizon"),
      chosen:await series("chosen"),other:await graph.locator("[data-series=fixed]").count()?await series("fixed"):null,
      cursor:await graph.locator(".frr-cursor").getAttribute("x1"),target:await graph.locator(".frr-target").getAttribute("y1")};
  };
  await expect(chosen).toHaveText("25.06%",{timeout:75000});
  await expect(root.locator("[data-status=over]").first()).toHaveText("Over limit");
  const initial=await values(),start=await plot();
  expect(initial).toEqual(["25.06%","31.23 min","116.47 min","20.42 min","170.05 min","239.95 min","62.47%","0.00%"]);
  await shot("start");
  await shot("chart",pane);
  const packet=await download("Export curve");
  expect(packet).toMatchObject({format:"fabric1.outage.v1",external_action_authorized:false,crews:1,
    inspections:8,degree:8,horizon:480,states:256,rule:"responsive"});
  expect(packet.reference).toMatch(/^foc_[a-f0-9]{64}$/);
  await budget.fill("481");
  await expect(root.getByRole("alert")).toContainText("between 0 and");
  await expect(pane).toHaveCount(0);
  await budget.fill("0");
  await expect(chosen).toHaveText("37.53%");
  await limit.fill("101");
  await expect(root.getByRole("alert")).toContainText("between 0 and 100%");
  await limit.fill("0");
  await root.getByRole("slider",{name:"Budget on chart"}).fill("480");
  await expect(chosen).toHaveText("0.00%");
  await expect(pane).toContainText("Within limit");
  const end=await values();
  await limit.fill("20");
  await root.getByRole("slider",{name:"Budget on chart"}).fill("35");
  await expect(budget).toHaveValue("35");
  expect(await values()).toEqual(initial);
  await go("Checks");
  const checks=await read(".fob-stats strong");
  await load(packet);
  await expect(root.getByRole("status")).toContainText("Matches recalculation");
  await load({...packet,crews:2});
  await expect(root.getByRole("status")).toContainText("does not match");
  await load(packet);
  await expect(root.getByRole("status")).toContainText("Matches recalculation");
  await shot("check",root.locator(".fob-ref"));
  await go("By inspection");
  await expect(root.locator("[data-inspection]")).toHaveCount(8);
  const history=await read("[data-inspection]>span");
  await shot("history",root.locator(".fob-history"));
  await go("Test one more crew");
  await expect(chosen).toHaveText("16.49%",{timeout:75000});
  await expect(root.locator("[data-risk=reference]")).toHaveText("25.06%");
  await expect(pane).toContainText("Within limit");
  await expect(root.locator("[data-difference]")).toContainText("-8.57 percentage points");
  const staffed=await values(),comparison=await plot();
  const second=await download("Export curve");
  expect(second.crews).toBe(2);
  expect(second.reference).not.toBe(packet.reference);
  await shot("compare",pane);
  await shot("pick",root.locator(".fob-list"));
  await go("By inspection");
  const staffedHistory=await read("[data-inspection]>span");
  const cases=await read(".fob-list>div>button:first-child span");
  await go("Budget");
  await go("Inspect 1 crew · After inspection · D8");
  await expect(chosen).toHaveText("25.06%");
  await go("Compare with 2 crews · After inspection · D8");
  await expect(root.locator("[data-risk=reference]")).toHaveCount(0);
  await go("Inspect 2 crews · After inspection · D8");
  await go("Checks");
  await load(packet);
  await expect(root.getByRole("status")).toContainText("does not match");
  await load(second);
  await expect(root.getByRole("status")).toContainText("Matches recalculation");
  await go("Use in repair study");
  await expect(page.locator(".frr-board [data-fact=minutes]")).toHaveText("17.38 min");
  expect(errors).toEqual([]);
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/outage-"+width+".json",
    JSON.stringify({initial,start,end,checks,history,staffed,comparison,staffedHistory,cases,packet,second}));
});
