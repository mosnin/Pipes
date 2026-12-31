import {chooseOption} from "./choose-option";
import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("traces wire cuts, compound outages and a misleading folded connection at "+width,async({page})=>{
  test.setTimeout(240000);
  page.setDefaultTimeout(31000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const route=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=drive&view=structure&from=shaft&to=motor";
  await page.goto(route,{waitUntil:"domcontentloaded",timeout:85000});
  const panel=page.locator(".rx");
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const radio=(name:string)=>panel.getByRole("radio",{name,exact:true}).click();
  const field=(name:string)=>panel.getByLabel(name,{exact:true});
  const evidence:Record<string,unknown>={};
  const small=width<410;
  const rows=panel.locator(".rx-wire");
  const open=(rank:number)=>panel.locator('[data-wire="'+rank+'"] .rx-case').click();
  const checks=async(verdict:string,paths:number,forced:number)=>{
    await expect(panel.locator(".rx-verdict")).toHaveText(verdict);
    await expect(panel.locator("[data-metric] strong")).toHaveText([String(paths),String(paths),String(forced)]);
  };
  async function read(label:string,shot=false,side=false){
    await page.mouse.move(1,1);
    if(small&&side)await go("Details ↓");
    else if(label!=="paths")await panel.locator(".rx-endpoints").evaluate(n=>n.scrollIntoView({block:"start"}));
    await expect.poll(()=>panel.locator(".sx-graphic").evaluate(n=>{
      const svg=n.querySelector("svg")!;
      return Math.max(Math.abs(n.clientWidth-svg.clientWidth),Math.abs(n.clientHeight-svg.clientHeight));
    })).toBeLessThan(2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    expect(await panel.evaluate(n=>[...n.querySelectorAll(
      ".sx-main,.sx-chart,.sx-legend,.sx-guide,.sx-tools,.sx-aside,.sx-actions,.sx-depth,.sx-graphic,.rx-case,.rx-endpoints,.rx-review,.rx-links,.rx-lines,.rx-open,.rx-duo,.sx-stats,[role=radiogroup]"
    )].filter(i=>i.scrollWidth>i.clientWidth+2).map(i=>[i.className,i.clientWidth,i.scrollWidth]))).toEqual([]);
    if(shot&&process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/routes-"+width+"-"+label+".png",animations:"disabled"
    });
    evidence[label]=await panel.evaluate(n=>({
      numbers:[...n.querySelectorAll("[data-metric] strong")].map(x=>Number(x.textContent)),
      verdict:n.querySelector(".rx-verdict")!.textContent,changes:n.querySelector(".rx-omitted span")?.textContent,
      endpoints:[...n.querySelectorAll(".rx-end small")].map(x=>x.textContent),
      selected:[...n.querySelectorAll(".sx-cell[data-role]")].map(x=>[x.getAttribute("data-role"),x.getAttribute("data-sx-path")]),
      flow:[...n.querySelectorAll(".sx-cell[data-flow]")].map(x=>[x.getAttribute("data-sx-path"),x.getAttribute("data-flow")]),
      cells:[...n.querySelectorAll(".sx-cell")].map(x=>[x.getAttribute("data-sx-path"),x.getAttribute("data-end")]),
      wireRows:[...n.querySelectorAll("[data-wire]")].map(x=>[Number(x.getAttribute("data-wire")),x.querySelector("small")!.textContent]),
      routes:[...n.querySelectorAll("[data-route]")].map(x=>[Number(x.getAttribute("data-route")),x.querySelector("small")!.textContent,x.querySelectorAll("small")[1].textContent]),
      groups:[...n.querySelectorAll(".sx-hits path")].map(g=>[g.getAttribute("d"),g.getAttribute("aria-label")]),
      marks:[...n.querySelectorAll(".sx-directions path")].map(g=>[Number(g.getAttribute("data-on")),Number(g.getAttribute("data-t")),g.getAttribute("transform")]),
      painted:[...n.querySelectorAll(".sx-wires path")].map(g=>[g.getAttribute("class"),g.getAttribute("d")]),
      gap:[...n.querySelectorAll(".rx-gap small")].map(x=>x.textContent),
      pairs:n.querySelector("[data-pairs]")?.getAttribute("data-pairs"),
      preview:[...n.querySelectorAll("[data-blocked]")].map(x=>[x.getAttribute("data-blocked"),x.textContent])
    }));
  }
  async function save(){
    const [d]=await Promise.all([page.waitForEvent("download"),go("Save study")]);
    expect(d.suggestedFilename()).toBe("fabric1-routes.json");
    const file=JSON.parse(await readFile(await d.path(),"utf8"));
    expect(file.external_action_authorized).toBe(false);
    return file;
  }
  const restore=async(x:unknown)=>field("Route study file").setInputFiles({
    name:"study.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(x))
  });
  await checks("Connected",2,1);
  await page.evaluate(()=>document.fonts.ready);
  await read("paths",true);
  if(small)await read("side",true,true);
  const file=await save();
  expect(file.always).toEqual([77]);
  expect(file.settings.direction).toBe("influence");
  await panel.locator('[data-route="1"]').click();
  await expect(rows).toHaveCount(7);
  await read("indirect");
  await radio("Cuts");
  await read("near",true);
  await chooseOption(panel.getByRole("button",{name:"Cut or membership",exact:true}),"far");
  await read("far");
  await chooseOption(panel.getByRole("button",{name:"Cut or membership",exact:true}),"sometimes");
  await expect(rows).toHaveCount(6);
  await open(76);
  await go("Cut with 76");
  await expect(rows).toHaveCount(2);
  await expect(panel.locator('[data-wire="76"]')).toBeVisible();
  await open(76);await go("Cut without 76");
  await expect(panel.locator('[data-wire="76"]')).toHaveCount(0);
  await go("Rehearse cut");
  await checks("No route",0,0);
  await read("outage",true,true);
  const blocked=await save();
  expect(blocked.summary).toMatchObject({minimum:0,baseline:2,omitted:2});
  await go("Restore all");
  await radio("Pairs");await go("Find pairs");
  await expect(panel.locator("[data-pairs]")).toHaveText("3 pairs");
  await read("pairs",true,true);
  await panel.getByRole("button",{name:/^Omit \d+ and \d+$/}).first().click();
  await expect(panel.locator('[data-metric="paths"] strong')).toHaveText("1");
  await read("combined");
  await radio("Wires");await go("Omitted 2");
  await rows.first().locator("button").first().click();
  await go("Restore wire");
  await expect(panel.locator('[data-metric="paths"] strong')).toHaveText("2");
  await go("Restore all");
  await go("Reverse route");
  await read("reverse");
  await radio("Wiring");
  await expect(panel.locator(".rx-end small")).toHaveText(["motor","shaft"]);
  await restore({...file,routes:[]});
  await expect(panel.getByRole("alert")).toContainText("do not match");
  await restore(blocked);
  await expect(panel.getByRole("status")).toContainText("checked");
  expect(await save()).toEqual(blocked);
  await restore(file);
  await checks("Connected",2,1);
  await go("Choose start");await field("Find start").fill("cooling.pack.coil.temperature");
  await go("Set start cooling.pack.coil.temperature");
  await expect(panel.locator(".rx-end small")).toHaveText(["cooling.pack.coil.temperature","motor"]);
  await radio("Rings");
  await read("selected");
  await go("← Structure");
  await expect(page.locator(".sx-name")).toContainText("Temperature");
  await page.goto("about:blank");
  await page.goto(route.replace("drive&view=structure&from=shaft&to=motor","research&view=structure&from=screen.first&to=screen.err_a&shape=rings"),
    {waitUntil:"domcontentloaded",timeout:85000});
  await checks("Apparent route only",0,0);
  await expect(panel.locator(".rx-gap")).toContainText("methods.miss");
  await read("break",true);
  if(small)await read("inside",true,true);
  await go("Show reachable quantities");
  const reach=panel.getByRole("group",{name:"Reachable quantities"});
  await expect(reach.locator("span")).toHaveCount(2);
  await expect(reach).toContainText("methods.volume");
  await expect(reach).not.toContainText("methods.miss");
  evidence.reach=await reach.locator("span").allTextContents();
  await go("Hide reachable quantities");
  await expect(reach).toHaveCount(0);
  await go("Expand all levels");
  await checks("No route",0,0);
  await read("expanded");
  await page.goto("about:blank");
  await page.goto(route.replace("drive&view=structure&from=shaft&to=motor","company&view=structure&from=team&to=sales"),
    {waitUntil:"domcontentloaded",timeout:85000});
  await checks("Connected by a detour",1,0);
  await read("detour",true);
  await radio("Paths");
  await expect(panel.locator("[data-route]")).toContainText("7 wires");
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/routes-"+width+".json",
    JSON.stringify({...evidence,file,blocked}));
  expect(errors).toEqual([]);
});
