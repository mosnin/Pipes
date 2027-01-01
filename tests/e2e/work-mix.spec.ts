import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("compares admission mixes, finds a decision boundary and checks a review at "+width,async({page})=>{
  test.setTimeout(185000);
  page.setDefaultTimeout(31000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const route=(process.env.FABRIC1_PREVIEW??"/preview")+"#/evaluations?view=mix";
  await page.goto(route,{waitUntil:"domcontentloaded",timeout:85000});
  const panel=page.locator(".wm"),editor=page.locator(".wm-editor");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  const metric=(name:string)=>panel.locator('[data-metric="'+name+'"]');
  const limit=field("Shift limit");
  const expectFits=async()=>{
    expect(await page.evaluate(()=>[...document.querySelectorAll(
      ".wm,.wm-editor,.wm-entry,.wm-graph,.wm-line,.wm-transfer,.wm-counts,.wm-summary,.wm-chart,.wm-controls,.wm-actions,.wm-names"
    )].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className))).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  };
  async function shot(name:string,selector:string){
    if(name!=="start")await page.locator(selector).first().evaluate(n=>n.scrollIntoView({block:"start"}));
    await expectFits();
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/mix-"+width+"-"+name+".png",animations:"disabled"
    });
  }
  async function save(){
    const [d]=await Promise.all([page.waitForEvent("download"),go("Save review")]);
    expect(d.suggestedFilename()).toBe("fabric1-work-mix.json");
    const file=JSON.parse(await readFile(await d.path(),"utf8"));
    expect(file.external_action_authorized).toBe(false);
    return file;
  }
  const restore=async(x:unknown)=>page.locator('input[aria-label="Choose work mix file"]').setInputFiles({
    name:"counts.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(x))
  });
  const read=async()=>{
    await expect(panel.locator(".wm-chart svg circle")).toHaveCount(2);
    return panel.evaluate(n=>{
      const svg=n.querySelector(".wm-chart svg")!;
      return {
        metrics:Object.fromEntries([...n.querySelectorAll("[data-metric]")].map(x=>[x.getAttribute("data-metric"),x.textContent])),
        entries:[...n.querySelectorAll(".wm-entry")].map(x=>[...x.querySelectorAll("b,em")].map(y=>y.textContent)),
        moves:[...n.querySelectorAll(".wm-move")].map(x=>[...x.children].map(y=>y.textContent)),
        endpoint:n.querySelector("[data-endpoint]")!.textContent,
        box:svg.getAttribute("data-box")!.split(" ").map(Number),
        label:svg.getAttribute("aria-label"),
        marker:Number(svg.querySelector(".wm-marker")!.getAttribute("x1")),
        target:Number(svg.querySelector(".wm-target")!.getAttribute("y1")),
        points:[...svg.querySelectorAll("circle")].map(p=>[Number(p.getAttribute("cx")),Number(p.getAttribute("cy"))]),
        lines:[...svg.querySelectorAll("polyline")].map(p=>p.getAttribute("points")!.split(" ").map(v=>v.split(",").map(Number)))
      };
    });
  };
  await expect(metric("raw")).toHaveText("+5.5 pp");
  await page.evaluate(()=>document.fonts.ready);
  await expect(metric("fixed")).toHaveText("+6.75 pp");
  await expect(metric("miss")).toHaveText("4.38%");
  await expect(metric("bounded")).toHaveText("+2.75 to +10.75 pp");
  await expect(panel).not.toContainText("Open starts favor");
  const fleet=await read();
  await shot("start",".wm-controls");
  const exported=await save();
  expect(JSON.stringify(exported)).not.toMatch(/Intake|Escalation|Research/);
  await go("Test 4.38% shift");
  await expect(metric("bounded")).toHaveText("+4.998 to +8.502 pp");
  await expect(metric("verdict")).toHaveText("Unresolved");
  const boundary=await read();
  await shot("edge",".wm-summary");
  await limit.fill("4.37");
  await expect(metric("verdict")).toHaveText("Target holds");
  const just=await read();
  await field("Move share of starts").press("ArrowRight");
  await expect(limit).toHaveValue("4.38");
  await panel.getByRole("radio",{name:"Upper"}).click();
  await expect(panel.locator(".wm-move")).toContainText("Escalation → Intake");
  const upper=await read();
  await go("No shift");
  await expect(metric("bounded")).toHaveText("+6.75 pp");
  await field("Target gain").fill("10");
  await go("Test 8.13% shift");
  await expect(metric("verdict")).toHaveText("Unresolved");
  await expect(button("Test 0% shift")).toHaveCount(0);
  await limit.fill("101");
  await expect(panel.getByRole("alert")).toContainText("Choose a shift");
  await expect(button("Save review")).toBeDisabled();
  await go("Reversal");
  await expect(metric("fixed")).toHaveText("−7.5 pp");
  await expect(metric("composition")).toHaveText("+13.5 pp");
  await expect(metric("verdict")).toHaveText("Below target");
  await expect(panel).toContainText("direction reverses");
  const reversal=await read();
  const reversalFile=await save();
  await shot("reverse",".wm-summary");
  await go("Missing group");
  await expect(panel).toContainText("Missing observations for Schedule");
  await expect(panel).toContainText("3 earlier and 6 later");
  const gaps=await read();
  const gapsFile=await save();
  await shot("missing",".wm-summary");
  await field("Reference mix").click();
  await page.getByRole("menuitemradio",{name:"Custom weights"}).click();
  await go("Edit starts");
  await expect(editor).toBeVisible();
  await go("Add group");
  await expect(editor.locator("fieldset")).toHaveCount(4);
  await go("Remove group 4");
  await field("Group 1 before delivered").fill("60");
  await go("Apply counts");
  await expect(editor.getByRole("alert")).toContainText("must fit");
  await field("Group 1 before delivered").fill("42");
  await field("Group 1 label").fill("Internal-only name");
  await field("Group 1 weight").fill("75");
  await field("Group 3 weight").fill("0");
  await shot("edit",".wm-editor");
  await go("Apply counts");
  await expect(panel).toContainText("Internal-only name");
  const edited=await save();
  expect(JSON.stringify(edited)).not.toContain("Internal-only");
  expect(edited.settings.weights).toEqual([75,25,0]);
  expect(edited.result.referenceShares).toEqual([.75,.25,0]);
  await restore({...edited,result:{...edited.result,verdict:"wrong"}});
  await expect(page.locator(".cloud-bar").getByRole("alert")).toContainText("does not agree");
  await expect(panel).toContainText("Internal-only name");
  await restore(edited);
  await expect(page.getByText(/Recomputed file/)).toBeVisible();
  await expect(panel).not.toContainText("Internal-only name");
  expect(await save()).toEqual(edited);
  await restore(exported.counts);
  await expect(page.getByText(/Local counts/)).toBeVisible();
  expect(await save()).toEqual(exported);
  await expectFits();
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/mix-"+width+".json",
    JSON.stringify({fleet,boundary,just,upper,reversal,gaps,exported,reversalFile,gapsFile,edited}));
  expect(errors).toEqual([]);
});
