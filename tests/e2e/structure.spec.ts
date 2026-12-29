import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("opens a nested system in layers and rings and checks resolved connections at "+width,async({page})=>{
  test.setTimeout(185000);
  page.setDefaultTimeout(31000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const route=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=drive&view=structure";
  await page.goto(route,{waitUntil:"domcontentloaded",timeout:85000});
  const panel=page.locator(".sx");
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const radio=(name:string)=>panel.getByRole("radio",{name,exact:true}).click();
  const field=(name:string)=>panel.getByLabel(name,{exact:true});
  const focus="cooling.pack.coil.temperature",peer="cooling.pack.shell.temperature";
  const cell=(path:string)=>panel.locator('[data-sx-path="'+path+'"]');
  const chart=panel.locator(".sx-graphic");
  const state=panel.locator(".sx-legend");
  const evidence:Record<string,unknown>={};
  const fit=async()=>{
    await expect.poll(()=>chart.evaluate(n=>{
      const svg=n.querySelector("svg")!;
      return Math.max(Math.abs(n.clientWidth-svg.clientWidth),Math.abs(n.clientHeight-svg.clientHeight));
    })).toBeLessThan(2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    expect(await panel.evaluate(n=>[...n.querySelectorAll(
      ".sx-main,.sx-chart,.sx-legend,.sx-guide,.sx-tools,.sx-aside,.sx-name,.sx-part,.sx-link,.sx-find,.sx-actions,.sx-depth,.sx-graphic,.sx-line"
    )].filter(i=>i.scrollWidth>i.clientWidth+2).map(i=>i.className))).toEqual([]);
  };
  async function read(label:string,shot=false){
    await page.mouse.move(1,1);
    await state.evaluate(n=>n.scrollIntoView({block:"nearest"}));
    await fit();
    if(shot&&process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/structure-"+width+"-"+label+".png",animations:"disabled"
    });
    evidence[label]=await panel.evaluate(n=>{
      const numbers=(el:Element,k:string)=>el.getAttribute(k)?.split(" ").map(Number);
      const svg=n.querySelector(".sx-svg")!;
      return {
        frame:numbers(svg,"data-frame"),legend:n.querySelector(".sx-legend>span")!.textContent,
        cells:[...svg.querySelectorAll(".sx-cell")].map(g=>{
          const rect=g.querySelector("rect"),sector=g.querySelector("path");
          return {id:Number(g.getAttribute("data-sx-id")),path:g.getAttribute("data-sx-path"),
            depth:Number(g.getAttribute("data-level")),end:g.getAttribute("data-end")==="true",
            focused:g.getAttribute("aria-pressed")==="true",span:numbers(g,"data-span"),
            rect:rect?["x","y","width","height"].map(k=>Number(rect.getAttribute(k))):null,
            sector:sector?numbers(sector,"data-sector"):null,outline:sector?.getAttribute("d")};
        }),
        links:[...svg.querySelectorAll(".sx-hits path")].map(g=>[g.getAttribute("d"),g.getAttribute("aria-label")]),
        painted:[...svg.querySelectorAll(".sx-wires path")].map(g=>[g.getAttribute("class"),g.getAttribute("d")]),
        stats:[...n.querySelectorAll(".sx-stats strong")].map(x=>Number(x.textContent)),
        time:n.querySelector(".sx-time input")?.getAttribute("aria-valuetext"),
        value:n.querySelector("[data-reading]")?.getAttribute("data-reading"),
        displayed:n.querySelector("[data-reading]")?.textContent
      };
    });
  }
  async function save(){
    const [d]=await Promise.all([page.waitForEvent("download"),go("Save view")]);
    expect(d.suggestedFilename()).toBe("fabric1-structure.json");
    const file=JSON.parse(await readFile(await d.path(),"utf8"));
    expect(file.external_action_authorized).toBe(false);
    return file;
  }
  const restore=async(x:unknown)=>field("Structure file").setInputFiles({
    name:"structure.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(x))
  });
  await expect(state).toContainText("69 leaves · 66 drawn · 14 folded");
  await page.evaluate(()=>document.fonts.ready);
  await read("layers",true);
  await radio("Rings");
  await read("rings",true);
  await go("Hide links");
  await expect(panel.locator(".sx-wires path")).toHaveCount(0);
  await go("Show links");
  await go("Show fewer levels");await go("Show fewer levels");
  await expect(state).toContainText("8 drawn · 72 folded");
  await read("low");
  const line=panel.locator("[data-group]").first();
  await line.focus();
  await page.keyboard.press("ArrowRight");
  await expect(panel.locator("[data-group]").nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.locator(".sx-list-title")).toContainText("Wires in this line");
  await panel.locator(".sx-link>button").first().click();
  await expect(panel.locator(".sx-addresses")).toContainText("From ·");
  await field("Find an occurrence").fill("temperature");
  await go("Select "+focus);
  await expect(cell(focus)).toHaveAttribute("aria-pressed","true");
  await expect(state).toContainText("27 drawn · 53 folded");
  await expect(panel.locator(".sx-link")).toHaveCount(5);
  await expect(panel.locator(".sx-time strong")).toContainText("317.94 K");
  await read("pinned",true);
  if(width<=390){
    await go("Details ↓");
    await expect(panel.locator(".sx-aside")).toBeFocused();
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/structure-"+width+"-details.png",animations:"disabled"
    });
    await go("Diagram ↑");await expect(chart).toBeFocused();
  }
  await panel.locator("[data-stat=incoming]").click();
  await expect(panel.locator(".sx-link")).toHaveCount(3);
  await field("Simulation sample").press("Home");
  await expect(field("Simulation sample")).toHaveValue("0");
  await radio("Layers");
  await read("inbound",true);
  const exported=await save();
  expect(exported.summary).toMatchObject({direction:"wiring",depth:1,focus,occurrences:2,shown:26,ends:22});
  await radio("Reuse");
  await go("Select "+peer);
  await expect(cell(peer)).toHaveAttribute("aria-pressed","true");
  await read("peer");
  await go("Zoom in diagram");
  await expect(button("Fit structure")).toContainText("150%");
  await expect.poll(()=>chart.evaluate(n=>n.scrollWidth/n.clientWidth)).toBeGreaterThan(1.48);
  await go("Fit structure");
  await radio("Influence");
  await go("Select root");
  await expect(panel.locator('[data-stat=inside] strong')).toHaveText("75");
  await read("influence");
  await go("Show more levels");await go("Show more levels");await go("Show more levels");
  await expect(state).toContainText("75 drawn · 0 folded");
  await read("expanded");
  await radio("Wiring");
  await expect(state).toContainText("80 drawn · 0 folded");
  await cell("cooling").focus();
  await page.keyboard.press("ArrowDown");
  await expect(cell("cooling.loss")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(cell("cooling.pack")).toBeFocused();
  await page.keyboard.press("Enter");
  await go("Open system");
  await expect(state).toContainText("20 leaves");
  await read("nested",true);
  await restore({...exported,links:[]});
  await expect(panel.getByRole("alert")).toContainText("do not match");
  await expect(state).toContainText("20 leaves");
  await restore({...exported,source:"fs_"+"0".repeat(64)});
  await expect(panel.getByRole("alert")).toContainText("revision");
  await restore(exported);
  await expect(panel.getByRole("status")).toContainText("View checked");
  await expect(state).toContainText("27 drawn · 53 folded");
  await expect(cell(focus)).toHaveAttribute("aria-pressed","true");
  expect(await save()).toEqual(exported);
  await go("On map");
  await expect(panel).toHaveCount(0);
  await expect(page.locator(".st-inspector")).toContainText("Temperature");
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/structure-"+width+".json",
    JSON.stringify({...evidence,exported}));
  expect(errors).toEqual([]);
});
