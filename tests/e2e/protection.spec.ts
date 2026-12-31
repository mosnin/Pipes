import {chooseOption} from "./choose-option";
import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("prices shared protection across nested services and rechecks saved decisions at "+width,async({page})=>{
  test.setTimeout(285000);
  page.setDefaultTimeout(28000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const url=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=transfers&view=structure&from=primary&to=loss&cause=custom&protection=cooling";
  await page.goto(url,{waitUntil:"domcontentloaded",timeout:90000});
  const panel=page.locator(".rx");
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const radio=(name:string)=>panel.getByRole("radio",{name,exact:true}).click();
  const field=(name:string)=>panel.getByLabel(name,{exact:true});
  const pick=(name:string,id:number|string)=>chooseOption(panel.getByRole("button",{name,exact:true}),String(id));
  const check=(cost:string)=>expect(panel.locator("[data-price]")).toHaveText(cost);
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const small=width<500;
  async function capture(id:string,side=false){
    await page.mouse.move(1,1);
    if(small){
      const anchor=id==="adding"?".cx-editor":side?".sx-aside":".px-heading";
      await panel.locator(anchor).evaluate(el=>el.scrollIntoView({block:"start"}));
    }
    const row=await panel.evaluate(n=>({
      width:document.documentElement.scrollWidth,inner:window.innerWidth,
      excess:[...n.querySelectorAll(".px-heading,.sx-stats,.cx-lab,.rx-aside,.rx-title,.sx-tools,.cx-editor,.cx-toolbar,.cx-event,.cx-field,.cx-fields,.sx-bottom,.sx-main,.sx-guide,.px-table,.px-scroll")]
        .filter(el=>el.scrollWidth>el.clientWidth+2).map(e=>e.className),
      status:n.querySelector("[data-price]")?.getAttribute("data-price"),
      metrics:[...n.querySelectorAll("[data-metric] strong")].map(e=>e.textContent),
      controls:[...n.querySelectorAll("tr[data-control]")].map(tr=>({id:Number(tr.getAttribute("data-control")),
        chosen:tr.getAttribute("data-chosen"),excluded:tr.getAttribute("data-excluded"),name:tr.querySelector(".cx-event span")?.textContent,
        cells:[...tr.querySelectorAll("td")].map(e=>e.textContent)})),
      routes:[...n.querySelectorAll("tr[data-duty]")].map(tr=>[...tr.querySelectorAll("td")].map(e=>e.textContent)),
      charges:[...n.querySelectorAll("tfoot td")].slice(2).map(el=>el.textContent),
      lines:[...n.querySelectorAll(".sx-wires path")].filter(e=>e.matches(".sx-route,.sx-cut")).map(e=>e.getAttribute("d")),
      legend:n.querySelector(".rx-tone")?.textContent
    }));
    expect(row.width).toBeLessThanOrEqual(row.inner+1);
    expect(row.excess).toEqual([]);
    evidence[id]=row;
    if(caps)await page.screenshot({path:caps+"/protect-"+width+"-"+id+".png",animations:"disabled"});
  }
  async function save(){
    const [d]=await Promise.all([page.waitForEvent("download"),go("Save plan")]);
    expect(d.suggestedFilename()).toBe("fabric1-protection.json");
    const f=JSON.parse(await readFile(await d.path(),"utf8"));
    expect(f.external_action_authorized).toBe(false);
    expect(f.study).toMatch(/^fp_[a-f0-9]{64}$/);
    return f;
  }
  const restore=async(x:unknown)=>field("Route study file").setInputFiles({
    name:"study.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(x))
  });
  const control=async(id:number)=>panel.locator('tr[data-control="'+id+'"] button').click();
  await check("7");
  await page.evaluate(()=>document.fonts.ready);
  await expect(panel.locator("tr[data-duty] td")).toHaveText(["9","8","Survives","9","5","Survives","9","4","Survives"]);
  await expect(panel.locator('tr[data-chosen="true"]')).toHaveCount(3);
  await capture("joint");
  const tones=await panel.evaluate(el=>["tr[data-chosen=true] td[data-hit=true]","[data-result=pass]","[data-result=fail]"].map(sel=>getComputedStyle(el.querySelector(sel)!).color));
  expect(tones[0]).toBe(tones[1]);
  expect(tones[0]).not.toBe(tones[2]);
  if(small)await capture("summary",true);
  const original=await save();
  expect(original.result.selected).toEqual([0,2,5]);
  await radio("Rings");
  await expect(panel.locator(".sx-wires .sx-route").first()).toBeVisible();
  await capture("after");
  await go("Before");
  await expect(panel.locator(".sx-wires .sx-cut").first()).toBeVisible();
  await go("Show more levels");
  await capture("before");
  await radio("Layers");
  await pick("Inspect route",1);
  await expect(panel.locator(".rx-tone")).toHaveText("Surviving path · 1");
  await capture("layers");
  await radio("Compare");
  await go("Loss 2");
  await expect(panel.locator(".rx-review")).toContainText("Charge 3");
  await capture("crossing",true);
  await field("Filter controls").fill("cooling");
  await expect(panel.locator("tr[data-control]")).toHaveCount(1);
  await control(5);
  await field("Filter controls").fill("");
  await go("Exclude");
  await check("9");
  await capture("excluded",true);
  const excluded=await save();
  await go("Include");
  await control(3);
  await go("Require");
  await check("8");
  await capture("required",true);
  const required=await save();
  await go("Release");
  await check("7");
  await radio("Routes");
  await go("Edit route");
  await field("Loss tolerance").fill("8");
  await go("Apply route");
  await check("5");
  await capture("reduced");
  await go("Add route");
  await pick("From part","reserve");
  await pick("To part","loss");
  await field("Loss tolerance").fill("9");
  await go("Apply route");
  await expect(panel.locator("tr[data-duty]")).toHaveCount(4);
  await go("Remove route");
  await check("5");
  await go("← Causes");
  await expect(panel.locator("[data-cause-cost]")).toHaveText("8");
  await go("Plan protection →");
  await check("5");
  await restore(original);
  await check("7");
  await panel.locator(".cx-lab summary").click();
  await pick("Branches",0);
  await check("2–24");
  await capture("bounded",true);
  const bounded=await save();
  await pick("Probe limit",2);
  await check("Unknown");
  await capture("unknown",true);
  const unknown=await save();
  await restore(original);
  await check("7");
  await radio("Controls");
  await go("Add control");
  await field("Control name").fill("Spare bus");
  await field("Cost").fill("1");
  await expect(button("Apply control")).toBeDisabled();
  await panel.getByRole("checkbox",{name:/^0 · Shared supply/}).check();
  await radio("Wires");
  for(const k of [90,155,171]){
    await field("Find target").fill(String(k));
    await panel.getByRole("checkbox",{name:new RegExp("^"+k+" ")}).check();
  }
  await capture("adding");
  await go("Apply control");
  await check("1");
  await capture("new",true);
  const spare=await save();
  await go("Edit control");
  await field("Cost").fill("2");
  await go("Apply control");
  await check("2");
  await go("Remove");
  await check("7");
  await restore({...original,result:{...original.result,upper:3}});
  await expect(panel.getByRole("alert")).toContainText("do not match");
  await check("7");
  await go("Add control");
  await field("Control name").fill("Stale entry");
  await restore(original);
  await expect(panel).toContainText("route evidence checked");
  await expect(field("Control name")).toHaveCount(0);
  await go("← Causes");
  await pick("Failure model","definition");
  await go("Plan protection →");
  await check("1");
  await capture("automatic");
  await radio("Controls");
  await go("Start empty");
  await check("Impossible");
  await capture("impossible",true);
  const impossible=await save();
  await radio("Losses");
  await go("Add control for loss");
  await field("Control name").fill("Replacement");
  await go("Add events from loss 1");
  await go("Apply control");
  await check("1");
  await go("← Causes");
  await restore(original);
  await check("7");
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/protect-"+width+".json",JSON.stringify({evidence,original,bounded,unknown,impossible,excluded,required,spare}));
});
