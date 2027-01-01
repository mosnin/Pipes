import {chooseOption} from "./choose-option";
import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("compares shared sources, excludes causes and verifies overlapping failure costs at "+width,async({page})=>{
  test.setTimeout(245000);
  page.setDefaultTimeout(31000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const url=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=transfers&view=structure&from=primary&to=loss&cause=definition&shape=coverage";
  await page.goto(url,{waitUntil:"domcontentloaded",timeout:85000});
  const panel=page.locator(".rx"), grid=panel.locator(".cx-table");
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const radio=(name:string)=>panel.getByRole("radio",{name,exact:true}).click();
  const field=(name:string)=>panel.getByLabel(name,{exact:true});
  const check=(cost:string)=>expect(panel.locator("[data-cause-cost]")).toHaveText(cost);
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const small=width<500;
  async function capture(id:string,side=false){
    await page.mouse.move(1,1);
    if(small){
      if(id==="adding")await panel.locator(".cx-editor").evaluate(n=>n.scrollIntoView({block:"start"}));
      else if(side)await go("Details ↓");
      else await panel.locator(".rx-endpoints").evaluate(n=>n.scrollIntoView({block:"start"}));
    }
    const row=await panel.evaluate(n=>({
      width:document.documentElement.scrollWidth,inner:window.innerWidth,
      excess:[...n.querySelectorAll(".cx-result,.cx-lab,.rx-aside,.rx-title,.sx-tools,.cx-editor,.cx-toolbar,.cx-event,.cx-field,.cx-fields")]
        .filter(el=>el.scrollWidth>el.clientWidth+2).map(e=>e.className),
      status:n.querySelector(".cx-result")?.getAttribute("data-status"),
      price:n.querySelector("[data-cause-cost]")?.textContent,
      metrics:[...n.querySelectorAll("[data-metric] strong")].map(e=>e.textContent),
      mode:n.querySelector<HTMLElement>('.cx-field [data-slot="select-trigger"]')?.dataset.value,
      events:[...n.querySelectorAll("tr[data-event]")].map(tr=>({id:Number(tr.getAttribute("data-event")),
        chosen:tr.getAttribute("data-chosen"),excluded:tr.getAttribute("data-excluded"),name:tr.querySelector(".cx-event span")?.textContent,
        cells:[...tr.querySelectorAll("td")].map(e=>e.textContent)})),
      lines:[...n.querySelectorAll(".sx-wires path")].filter(e=>e.matches(".sx-route,.sx-cut")).map(e=>e.getAttribute("d")),
      legend:n.querySelector(".rx-tone")?.textContent
    }));
    expect(row.width).toBeLessThanOrEqual(row.inner+1);
    expect(row.excess).toEqual([]);
    evidence[id]=row;
    if(caps)await page.screenshot({path:caps+"/causes-"+width+"-"+id+".png",animations:"disabled"});
  }
  async function save(){
    const [d]=await Promise.all([page.waitForEvent("download"),go("Save study")]);
    expect(d.suggestedFilename()).toBe("fabric1-causes.json");
    const f=JSON.parse(await readFile(await d.path(),"utf8"));
    expect(f.external_action_authorized).toBe(false);
    return f;
  }
  const restore=async(x:unknown)=>field("Route study file").setInputFiles({
    name:"study.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(x))
  });
  await check("1");
  await page.evaluate(()=>document.fonts.ready);
  await expect(grid.locator('tr[data-chosen="true"] td')).toHaveText(["1","1","1"]);
  await expect(panel).toContainText("One cause can break both wire-disjoint paths.");
  await capture("shared");
  if(small)await capture("result",true);
  const original=await save();
  expect(original.result.removed).toEqual([90,155,171,172]);
  await field("Filter causes").fill("armature.loss");
  await expect(grid.locator("tbody tr")).toHaveCount(1);
  await grid.locator(".cx-event").click();
  await expect(button("Inspect event")).toHaveAttribute("data-value",String(original.result.selected[0]));
  await radio("Rings");
  await expect(panel.locator(".sx-cut").first()).toBeVisible();
  await capture("selected");
  await go("Exclude event");
  await check("No cut");
  await expect(panel.locator(".sx-wires .sx-route").first()).toBeVisible();
  await capture("survives",true);
  await go("Clear exclusions");
  await go("Rehearse cut");
  await check("0");
  await expect(panel.locator('[data-metric="paths"] strong')).toHaveText("0");
  await go("Show more levels");
  await check("0");
  await go("Undo rehearsal");
  await check("1");
  await chooseOption(button("Failure model"),"source");
  await check("2");
  await radio("Coverage");
  await expect(grid.locator('tr[data-chosen="true"]')).toHaveCount(2);
  await capture("source");
  await chooseOption(button("Failure model"),"system");
  await check("2");
  await chooseOption(button("Failure model"),"custom");
  await check("No cut");
  async function add(name:string,cost:number,ranks:number[]){
    await go("Add event");
    await field("Event name").fill(name);
    await field("Cost").fill(String(cost));
    await expect(button("Apply event")).toBeDisabled();
    for(const k of ranks){
      await field("Find wire").fill(String(k));
      await panel.getByRole("checkbox",{name:new RegExp("^"+k+" ")}).check();
    }
    if(name==="Cabinet")await capture("adding");
    await go("Apply event");
  }
  await add("Cabinet",8,[171,172]);
  await add("Left",5,[171]);
  await add("Right",4,[172]);
  await check("8");
  await capture("custom",true);
  await radio("Wiring");
  await expect(button("Failure model")).toHaveAttribute("data-value","source");
  await chooseOption(button("Failure model"),"system");
  await radio("Influence");
  await expect(button("Failure model")).toHaveAttribute("data-value","custom");
  await check("8");
  const snapshot=await save();
  expect(snapshot.result.selected).toEqual([0]);
  await go("Exclude cut events");
  await check("9");
  await capture("separate",true);
  await chooseOption(button("Inspect event"),"2");
  await go("Edit event");
  await field("Cost").fill("6");
  await go("Apply event");
  await check("11");
  await go("Remove event");
  await check("No cut");
  await restore({...snapshot,result:{...snapshot.result,upper:3}});
  await expect(panel.getByRole("alert")).toContainText("do not match");
  await check("No cut");
  await go("Add event");
  await field("Event name").fill("Out of date");
  await restore(snapshot);
  await expect(field("Event name")).toHaveCount(0);
  await expect(panel).toContainText("affected wires checked");
  await check("8");
  await panel.locator(".cx-lab summary").click();
  await chooseOption(button("Search limit"),"2");
  await check("1–17");
  await capture("bounded",true);
  const bounded=await save();
  await restore(original);
  await check("1");
  await go("← Routes");
  await expect(panel.getByRole("radio",{name:"Paths",exact:true})).toBeChecked();
  await go("Shared causes →");
  await check("1");
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/causes-"+width+".json",JSON.stringify({evidence,original,snapshot,bounded}));
});
