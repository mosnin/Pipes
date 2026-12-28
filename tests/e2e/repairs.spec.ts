import {readFile,writeFile} from "node:fs/promises";
import {test,expect,type Locator} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("replays shared repairs and checks a decision without dispatching at "+width,async({page})=>{
  test.setTimeout(180000);
  page.setDefaultTimeout(25000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=inference&view=reliability&panel=repairs",
    {waitUntil:"domcontentloaded",timeout:85000});
  const root=page.locator(".frr-board");
  const button=(name:string,within=root)=>within.getByRole("button",{name,exact:true});
  const go=(s:string)=>button(s).click();
  const shot=async (label:string,part?:Locator)=>{
    if(part)await part.evaluate(n=>n.scrollIntoView({block:"center"}));
    else await page.locator(".rf-reliability").evaluate(n=>n.scrollTop=0);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/repair-"+width+"-"+label+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await root.locator(".frr-facts,.frr-plot,.frr-pane,.frr-params,.frr-group,.frr-key,.frr-line,.frr-call,.frr-neighbors,.frr-comparison,.frr-ledger")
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
    await root.locator('input[type="file"]').setInputFiles({name:"repair.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  };
  const facts=()=>read("[data-fact]");
  const results=root.locator("[data-fact=minutes]");
  await expect(results).toHaveText("31.23 min",{timeout:60000});
  expect(await facts()).toEqual(["31.23 min","37.53%","10.87%","5.94 min"]);
  await expect(root).toContainText("Synthetic rates");
  await shot("forecast");
  await shot("chart",root.locator(".frr-plot"));
  const initial=await facts();
  const packet=await download("Export policy");
  expect(packet).toMatchObject({format:"fabric1.repair-policy.v1",external_action_authorized:false,
    summary:{causes:10,configurations:"1024",states:256,comparison:"within",bestFixedComparison:"over"}});
  const score=await read(".frr-score>span");
  const plots=[];
  for(const name of ["Minutes down","Down now","First event","Queue"]){
    await go(name);
    const graph=root.locator(".frr-grid svg");
    plots.push({name,top:await graph.getAttribute("data-top"),key:await read(".frr-key strong"),
      responsive:await graph.locator("[data-series=responsive]").getAttribute("points"),
      fixed:await graph.locator("[data-series=fixed]").getAttribute("points")});
  }
  await go("Minutes down");
  await root.getByRole("slider",{name:"Time on chart"}).fill("4");
  await expect(root.locator(".frr-range")).toContainText("Hour 4");
  await go("Inspect this decision");
  const shell=root.locator(".frr-pane[data-state]");
  await expect(shell).toHaveAttribute("data-review","4");
  await root.getByLabel("State ID",{exact:false}).fill("28");
  await go("Inspect state");
  await expect(shell).toHaveAttribute("data-state","28");
  await expect(root.locator(".frr-call strong")).toHaveText("West power");
  await expect(root.locator(".frr-choices [data-selected=true]")).toContainText("129.09 min");
  const options=await read(".frr-choices>div>*");
  const rates=await root.locator("[data-rate]").evaluateAll(ns=>ns.map(n=>[n.getAttribute("data-rate"),n.getAttribute("data-destination")]));
  await shot("decision",root.locator(".frr-neighbors"));
  await go("Repair West power");
  await expect(shell).toHaveAttribute("data-state","20");
  await expect(shell).toContainText("Available");
  await go("Fail West power");
  await expect(shell).toHaveAttribute("data-state","28");
  await go("Later");
  await expect(shell).toHaveAttribute("data-review","5");
  await go("Activity");
  await expect(root.getByText(packet.digest)).toBeVisible();
  const counters=await read(".frr-ledger>div>span");
  await shot("checks",root.locator(".frr-ledger"));
  await go("Compare runs");
  await go("Add crew");
  await expect(results).toHaveText("17.38 min");
  const staffed=await facts();
  await go("Compare runs");
  await go("Remove crew");
  await expect(results).toHaveText("31.23 min");
  await go("Compare runs");
  await go("One review");
  await expect(results).toHaveText("37.17 min");
  await go("Compare runs");
  await expect(root.locator(".frr-comparison")).toHaveCount(3);
  await shot("staffing",root.locator(".frr-history"));
  const trials=await read(".frr-comparison>div");
  await button("Reopen",root.locator('[data-teams="1"][data-periods="8"]')).click();
  await expect(results).toHaveText("31.23 min");
  await go("Edit study");
  await root.getByLabel("East power initially failed").fill("1");
  await root.getByLabel("West power initially failed").fill("1");
  await root.getByLabel("East replicas initially failed").fill("1");
  await shot("model",root.locator(".frr-group").nth(2));
  const request=await download("Save inputs");
  expect(request.groups[2].failed).toBe(1);
  await go("Run study");
  await expect(root).toContainText("Any recovery");
  await expect(results).toContainText("188.");
  const started=await facts();
  await load(packet);
  await expect(root).toContainText("Every saved field matches this replay");
  expect(await facts()).toEqual(initial);
  await load({...packet,rows:packet.rows.slice(1)});
  await expect(root).toContainText("The saved policy differs");
  expect(await facts()).toEqual(initial);
  await go("Edit study");
  await go("Priorities");
  await go("Lower Routing in East first");
  await go("JSON");
  await go("Copy fields into editor");
  const area=root.getByLabel("Repair specification");
  const raw=JSON.parse(await area.inputValue());
  expect(raw.policies[1].priority[0]).toBe("identity");
  raw.groups[0].causes.push("@identity");
  await area.fill(JSON.stringify(raw));
  await go("Run study");
  await expect(root.getByRole("alert")).toContainText("only once");
  await load(packet);
  await expect(results).toHaveText("31.23 min");
  const nav=page.getByRole("navigation",{name:"Failure analysis"});
  await button("Fault tree",nav).click();
  await expect(page.locator(".rf-facts")).toContainText("Failure probability");
  await button("Repairs",nav).click();
  await expect(results).toHaveText("31.23 min");
  expect(errors).toEqual([]);
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/repair-"+width+".json",
    JSON.stringify({initial,score,plots,options,rates,counters,staffed,trials,started,digest:packet.digest}));
});
