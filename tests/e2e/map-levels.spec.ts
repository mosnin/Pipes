import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("pins an occurrence, traces its connections and restores a verified map at "+width,async({page})=>{
  test.setTimeout(185000);
  page.setDefaultTimeout(31000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const route=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=drive&panel=levels";
  await page.goto(route,{waitUntil:"domcontentloaded",timeout:85000});
  const panel=page.locator(".flv"),map=page.locator(".st-atlas");
  const slider=panel.getByRole("slider",{name:"Point limit"});
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const search=panel.getByRole("textbox",{name:"Find a system or part"});
  const focus="cooling.pack.coil.temperature";
  const upload=panel.locator('input[type="file"]');
  const wait=async()=>{
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    expect(errors).toEqual([]);
  };
  const shot=async(label:string,region="map")=>{
    if(region==="map")await page.locator(".st-body").evaluate(n=>n.scrollTo(0,0));
    else await panel.locator(region).evaluate(n=>n.scrollIntoView({block:"center"}));
    await wait();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toEqual(width);
    const wide=await page.locator(".flv .st-actions,.flv-top,.flv-fixed,.flv-row,.st-map-foot,.flv .st-strip,.flv-files p")
      .evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.tagName,n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/levels-"+width+"-"+label+".png",animations:"disabled"});
  };
  const download=async(name:string)=>{
    const done=page.waitForEvent("download");
    await go(name);
    return readFile(await (await done).path(),"utf8");
  };
  const read=async()=>{
    await wait();
    const marks=await map.locator(".st-dot").evaluateAll(nodes=>nodes.map(n=>[
      n.getAttribute("data-point"),n.getAttribute("data-kind"),n.getAttribute("aria-label"),n.querySelector("title")?.textContent]));
    const edges=await map.locator(".st-wire").evaluateAll(nodes=>nodes.map(n=>[
      n.getAttribute("data-from"),n.getAttribute("data-to"),n.getAttribute("data-count"),n.querySelector("title")?.textContent]));
    const facts=await panel.locator("[data-level]").allTextContents();
    const rows=await panel.locator(".flv-row").evaluateAll(nodes=>nodes.map(n=>[
      n.querySelector(".flv-chevron")?.getAttribute("aria-label"),n.querySelector("small")?.textContent]));
    return {facts,marks,edges,rows};
  };
  const restore=async(data:unknown)=>upload.setInputFiles({name:"saved.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
  await expect(slider).toHaveValue("24");
  await expect(map.locator(".st-dot")).toHaveCount(24);
  await shot("initial");
  const opening=await read();
  expect(opening.facts).toEqual(["24 / 24","5 / 11","27","53"]);
  await search.fill("coil.temperature");
  await go("Pin "+focus);
  await go("Clear search");
  await expect(slider).toHaveAttribute("min","22");
  await expect(page.getByLabel("Chart variable",{exact:true})).toContainText("Temperature");
  await expect(map.locator('[data-point="'+focus+'"]')).toHaveCount(1);
  await page.mouse.move(0,0);
  if(width<600)await go("Back to map");
  await shot("pin");
  const pinned=await read();
  expect(pinned.facts).toEqual(["22 / 24","3 / 11","27","53"]);
  await go("Fold cooling.pack");
  await expect(panel.getByRole("alert")).toContainText("Release the pins");
  await go("Links");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await slider.press("Home");
  await expect(slider).toHaveValue("22");
  await slider.press("PageUp");
  const limit=Number(await slider.inputValue());
  expect(limit).toBeGreaterThan(22);
  const links=await read();
  const data=JSON.parse(await download("Save map"));
  expect(data.format).toBe("fabric1.levels.v1");
  expect(data.source).toMatch(/^fs_[a-f0-9]{64}$/);
  expect(data.request).toEqual({priority:"links",budget:limit,pin:[focus],fold:[]});
  expect(data.external_action_authorized).toBe(false);
  expect(data.points.length).toEqual(links.marks.length);
  expect(data.links.length).toEqual(links.edges.length);
  const mermaid=await download("Mermaid");
  expect(mermaid.startsWith("flowchart LR")).toBe(true);
  expect(mermaid.match(/(?:-->|==>|-\.->)\|/g)?.length).toBe(data.summary.shown);
  await go("Manual");
  const manual=await read();
  expect(manual.marks.length).toBe(22);
  await go("Release all");
  await expect(map.locator(".st-dot")).toHaveCount(6);
  await map.getByRole("button",{name:"Expand in map Cooling circuit"}).press("Enter");
  await expect(button("Remove override cooling")).toBeVisible();
  const direct=await read();
  await go("Fold cooling");
  await expect(map.locator(".st-dot")).toHaveCount(6);
  await expect(button("Remove override cooling")).toHaveText("Unfold");
  await go("Reset");
  await restore({...data,summary:{...data.summary,shown:42}});
  await expect(panel.getByRole("alert")).toContainText("do not match");
  await restore({...data,source:"fs_"+"1".repeat(64)});
  await expect(panel.getByRole("alert")).toContainText("original system revision");
  expect(await read()).toEqual(opening);
  await restore(data);
  await expect(panel.getByRole("status")).toContainText("checked");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  expect(await read()).toEqual(links);
  await shot("files",".flv-files");
  await shot("restored");
  await page.locator(".st-map-foot").getByRole("button",{name:"Full map"}).click();
  await expect(map.locator(".st-dot")).toHaveCount(69);
  await page.getByRole("button",{name:"Choose levels",exact:true}).click();
  await expect(slider).toHaveValue("24");
  expect(await read()).toEqual(opening);
  if(process.env.FABRIC1_SCREENSHOTS){
    await writeFile(process.env.FABRIC1_SCREENSHOTS+"/levels-"+width+".json",
      JSON.stringify({opening,pinned,limit,links,data,mermaid,manual,direct}));
  }
  expect(errors).toEqual([]);
});
