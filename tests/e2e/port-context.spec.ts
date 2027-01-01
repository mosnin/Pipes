import {chooseOption} from "./choose-option";
import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("compares port paths across copies, changes boundaries and reuses verified requirements at "+width,async({page})=>{
  test.setTimeout(285000);
  page.setDefaultTimeout(28000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const base=(process.env.FABRIC1_PREVIEW??"/preview")+"#";
  const panel=page.getByRole("region",{name:"Port checks",exact:true});
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const radio=(name:string)=>panel.getByRole("radio",{name,exact:true}).click();
  const pick=(name:string,value:string)=>chooseOption(button(name),value);
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const openExample=async(path:string)=>{
    await page.goto("about:blank");
    await page.goto(base+path,{waitUntil:"domcontentloaded",timeout:80000});
    await expect(panel).toBeVisible({timeout:34000});
  };
  async function capture(id:string,anchor:string=".sx-main"){
    await page.mouse.move(1,1);
    if(width<1050)await panel.locator(anchor).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    const row=await panel.evaluate(n=>{
      const text=(sel:string)=>[...n.querySelectorAll(sel)].map(e=>e.textContent);
      return {
        width:document.documentElement.scrollWidth,inner:innerWidth,
        excess:[...n.querySelectorAll(".sx-tools,.sx-actions,.sx-main,.sx-guide,.sx-aside,.ports-grid,.ports-pin,.ports-locations,.ports-rule,.ports-step,.ports-pair,.ports-copy,.ports-labels,.sx-bottom")]
          .filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className),
        cells:text(".ports-grid td button"),columns:text(".ports-grid thead th span"),
        alias:[...n.querySelectorAll(".ports-grid td button")].map(b=>Number(b.getAttribute("data-binding")==="true")),
        summary:text(".ports-key span"),copies:text(".ports-copy span"),steps:text(".ports-step strong"),events:text(".ports-step small"),
        status:text(".ports-result button[data-status]"),focusStatus:text(".ports-result small [data-status]"),selected:text(".ports-result strong"),pair:text(".ports-result>span"),
        links:[...n.querySelectorAll(".sx-wires .sx-route")].map(e=>e.getAttribute("d")),
        depth:text(".sx-depth span"),checks:text(".ports-rule small"),bindings:text(".ports-pin>span")
      };
    });
    expect(row.width).toBeLessThanOrEqual(row.inner+1);
    expect(row.excess).toEqual([]);
    evidence[id]=row;
    if(caps)await page.screenshot({path:caps+"/ports-"+width+"-"+id+".png",animations:"disabled"});
  }
  const save=async(kind:"rules"|"review")=>{
    const [file]=await Promise.all([page.waitForEvent("download"),go("Save "+kind)]);
    expect(file.suggestedFilename()).toBe("fabric1-port-"+kind+".json");
    return JSON.parse(await readFile(await file.path(),"utf8"));
  };
  const load=async(data:object)=>panel.locator('input[type="file"]').setInputFiles({
    name:"review.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))
  });
  const state=panel.locator(".ports-result");
  const chart=panel.locator(".sx-graphic");
  const alert=panel.getByRole("alert");
  await openExample("/studio?example=water&view=structure&ports=delivery&fromPort=depth&toPort=stored&expect=no-return");
  await expect(state).toContainText("Via host");
  await expect(state).toContainText("1 rule · Fail");
  await expect(panel.locator(".ports-copy")).toHaveCount(2);
  await expect(panel.locator(".ports-step")).toHaveCount(5);
  await capture("tanks");
  await capture("trail",".sx-aside");
  const review=await save("review");
  const contract=await save("rules");
  expect(review.result.outside.wires).toHaveLength(5);
  expect(contract.rules).toEqual([{from:"depth",to:"stored",expect:"no-return"}]);
  await panel.locator(".ports-copy").first().click();
  await expect(state).toContainText("No path");
  await expect(state).toContainText("This copy · Pass");
  await expect(state).toContainText("Family · 1 rule · Fail");
  await capture("source");
  await panel.locator(".ports-exclusion summary").click();
  await expect(panel.locator(".ports-exclusion p")).toContainText("It excludes source.volume");
  await capture("cut",".ports-exclusion");
  await pick("Scope","source");
  await expect(state).toContainText("1 rule · Pass");
  await capture("isolated");
  await radio("Rules");
  await pick("For every tank in scope","through");
  await go("Add rule");
  await expect(state).toContainText("2 rules · Fail");
  await capture("added",".sx-aside");
  await go("Remove Require host path for depth to stored");
  await expect(state).toContainText("1 rule · Pass");
  await pick("Scope","");
  await load(contract);
  await expect(panel.getByRole("status")).toContainText("Rules applied");
  await capture("reused",".sx-aside");
  await load({...review,external_action_authorized:true});
  await expect(alert).toContainText("does not match");
  await load(review);
  await expect(panel.getByRole("status")).toContainText("verified");
  await expect(state).toContainText("delivery.level");
  await panel.locator('[data-point="3-2"]').press("ArrowLeft");
  await expect(panel.locator('[data-point="3-1"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.locator('[data-point="3-1"]')).toHaveAttribute("aria-pressed","true");
  await panel.locator('[data-point="0-2"]').click();
  await expect(state).toContainText("Same binding");
  await capture("alias");
  await panel.locator('[data-point="3-2"]').click();
  await go("Show map");
  await expect(chart).toHaveAttribute("data-shape","layers");
  await expect(chart.locator(".sx-wires .sx-route")).toHaveCount(1);
  await capture("layers");
  await panel.locator(".ports-step").last().click();
  await expect(panel.locator(".ports-message")).toContainText("Wire 21");
  await expect(chart.locator(".sx-wires .sx-route")).toHaveCount(1);
  await go("Reset");
  await radio("Rings");
  await expect(chart).toHaveAttribute("data-shape","rings");
  await capture("rings");
  await go("← Structure");
  await page.getByRole("button",{name:"Port checks",exact:true}).click();
  await expect(panel).toBeVisible();
  await openExample("/studio?example=transfers&view=structure&ports=primary.motor.armature&fromPort=voltage&toPort=emf&shape=rings");
  await expect(chart).toHaveAttribute("data-shape","rings");
  await expect(panel.locator(".sx-name")).toContainText("3 up");
  await capture("armature");
  await load(contract);
  await expect(alert).toContainText(/match|port IDs/);
  await radio("Matrix");
  await capture("motor");
  await pick("Scope","primary");
  await expect(state).toContainText("No path");
  await pick("To","current");
  await expect(panel.locator(".sx-name")).toContainText("2 up");
  await capture("drive");
  await pick("Scope","primary.motor");
  await capture("nested");
  await openExample("/studio?example=grid&view=structure&ports=north.clinic&fromPort=charge&toPort=level&shape=layers");
  await expect(chart).toHaveAttribute("data-shape","layers");
  await expect(state).toContainText("energy → north.clinic.energy");
  await capture("grid");
  await radio("Bindings");
  await expect(panel.locator(".ports-pin")).toHaveCount(4);
  await capture("bindings",".sx-aside");
  await pick("Scope","north");
  await expect(state).toContainText("Outside scope");
  await capture("outside");
  await radio("Path");
  await expect(panel.locator(".sx-aside")).toContainText("wider boundary");
  await pick("Scope","");
  await radio("Matrix");
  await expect(state).toContainText("Via host");
  await capture("owner");
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/ports-"+width+".json",JSON.stringify(evidence));
});
