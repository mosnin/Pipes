import {chooseOption} from "./choose-option";
import { expect,test } from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("prices observations, diagnoses a station and checks a nested replacement at "+width,async({page})=>{
  test.setTimeout(180000);
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const root=page.locator(".dx");
  const by=(name:string|RegExp)=>root.getByRole("button",{name,exact:typeof name==="string"});
  const field=(name:string)=>root.getByLabel(name,{exact:true});
  const start=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=handoff&view=stability&panel=experiments";
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const status=root.locator(".dx-indicator");
  const totals=root.locator(".dx-data strong");
  const outcome=root.locator(".dx-name small");
  const reading=root.locator(".dx-result");
  const shot=async(id:string,selector?:string)=>{
    await page.mouse.move(0,1);
    if(selector)await root.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>{el.scrollTop=0;});
    const v=await root.evaluate(el=>{
      const nodes=(sel:string)=>[...el.querySelectorAll<HTMLElement>(sel)];
      const content=(sel:string)=>nodes(sel).map(e=>e.textContent);
      const shown=(sel:string)=>nodes(sel).filter(e=>e.getClientRects().length>0);
      const excess=shown(".dx-col,.dx-limits,.dx-data,.dx-station,.dx-band,.dx-band summary,.dx-curve,.dx-measure,.dx-result,.dx-verdict,.dx-source,.dx-fields,.dx-mode,.dx-name,.dx-edit,.dx-tools")
        .filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className);
      return {width:document.documentElement.scrollWidth,excess,
        status:content(".dx-indicator"),summary:content(".dx-data strong"),detail:content(".dx-data > div > span"),
        limits:nodes(".dx-limits input").map(x=>(x as HTMLInputElement).value),
        rows:nodes(".dx-pairs button").map(b=>[b.getAttribute("aria-label"),b.dataset.covered,b.querySelector(":scope > span:last-child")?.textContent,
          [...b.querySelectorAll<HTMLElement>(".dx-cells i")].map(x=>[x.dataset.station,x.dataset.separates])]),
        curve:nodes(".dx-curve button").map(b=>[...b.querySelectorAll(":scope > span")].map(e=>e.textContent)),
        selected:content(".dx-name > span"),finding:content(".dx-name small"),need:content("aside .iv-nav small"),
        bands:nodes(".dx-station").map(e=>[e.querySelector("h4")?.childNodes[0]?.textContent,e.querySelector("small")?.textContent,
          [...e.querySelectorAll<HTMLElement>(".dx-band")].map(b=>[b.querySelector("strong")?.textContent,b.dataset.relation,b.querySelector("summary > span:last-child")?.innerHTML])]),
        result:content(".dx-result > *"),verdict:nodes(".dx-verdict").map(v=>[v.dataset.possible,v.querySelector("strong")?.textContent,v.querySelector("span:last-child small")?.textContent]),
        tests:content(".dx-measure strong"),input:nodes(".dx-measure input").map(e=>(e as HTMLInputElement).value)
      };
    });
    expect(v.width).toBeLessThanOrEqual(width);
    expect(v.excess).toEqual([]);
    evidence[id]=v;
    if(caps)await page.screenshot({path:caps+"/experiment-"+width+"-"+id+".png",animations:"disabled"});
  };
  await page.goto(start,{waitUntil:"domcontentloaded",timeout:88000});
  await expect(status).toContainText("Minimum verified · 9 of 9 pairs covered",{timeout:55000});
  await expect(totals).toHaveText(["12","5 / 9","4","3 / 3"]);
  await page.evaluate(()=>document.fonts.ready);
  await shot("plan");
  await root.locator(".dx-key summary").click();
  await expect(root.locator(".dx-key > div")).toHaveCount(6);
  await expect(root.locator(".dx-key > div").first()).toContainText("northIn plan1 credit");
  await root.locator(".dx-key summary").click();
  await by("Compare reduced with combined").press("Enter");
  await expect(root.locator(".dx-name")).toContainText("reduced / combined");
  await shot("pair",".dx-name");
  await by("All tests").click();
  await expect(root.locator(".dx-band")).toHaveCount(9);
  await shot("whole",".dx-name");
  await root.getByText("Assumptions and agent request",{exact:true}).click();
  const request=JSON.parse(await root.locator(".dx-trail pre").innerText());
  expect(request.name).toBe("simulate_assembly");
  expect(request.arguments.source).toBe("handoff");
  expect(request.arguments.switching.diagnose).toBe("dispatch");
  expect(request.arguments.switching).toMatchObject({pair:7,whole:true,expected:expect.stringMatching(/^fdg_[a-f0-9]{64}$/)});
  const saved=page.waitForEvent("download");
  await by("Export plan").click();
  const file=await readFile(await (await saved).path(),"utf8");
  const plan=JSON.parse(file);
  expect(plan.external_action_authorized).toBe(false);
  expect(plan.expected).toBe(request.arguments.switching.expected);
  expect(plan.evidence.tests).toEqual([0,1,2,7,8]);
  await by("Set budget to 10 credits").click();
  await expect(status).toContainText("Over budget · 8 of 9 pairs covered");
  await expect(outcome).toHaveText("Can agree");
  await shot("short",".dx-pairs");
  await by("Use 12 credits").click();
  await expect(status).toContainText("Minimum verified");
  await expect(field("Budget")).toHaveValue("12");
  await field("Missing stations").fill("1");
  await by("Recalculate").click();
  await expect(status).toContainText("No complete plan");
  await by("Compare reduced with combined").click();
  await by("All tests").click();
  await expect(outcome).toHaveText("Can agree");
  await expect(root.locator(".dx-station h4 small")).toContainText(["Missing",/Report as/,/Report as/]);
  await shot("ambiguous",".dx-name");
  await field("Faulty stations").fill("0");
  await by("Recalculate").click();
  await expect(totals.first()).toHaveText("7");
  await shot("missing");
  await field("Missing stations").fill("0");
  await by("Recalculate").click();
  await expect(totals.first()).toHaveText("3");
  await shot("clear");
  const load=(text:string)=>field("Saved experiment plan").setInputFiles({name:"plan.json",mimeType:"application/json",buffer:Buffer.from(text)});
  await load(JSON.stringify({...plan,evidence:{...plan.evidence,cost:1}}));
  await expect(root.getByRole("alert")).toContainText("reference changed");
  await expect(totals.first()).toHaveText("3");
  await load(file);
  await expect(totals.first()).toHaveText("12");
  await by("Check readings").click();
  await expect(reading).toContainText("Multiple groups fit");
  await chooseOption(field("Observation source"),"0");
  await expect(reading).toContainText("Group identified");
  await shot("readings",".dx-mode");
  await field("recovery displacement").fill("99");
  await field("response displacement").fill("99");
  await expect(reading).toContainText("standard");
  await expect(root.locator(".dx-verdict[data-possible=true]")).toHaveCount(2);
  await shot("fault",".dx-result");
  await field("response displacement").fill("");
  await expect(reading).toContainText("3 of 5 readings used · Missing north");
  await expect(reading).toContainText("One possible group");
  await shot("dropped",".dx-result");
  await field("response displacement").fill("12e-100");
  await expect(root.getByRole("alert")).toContainText("finite value");
  await by("Undo edits").click();
  await expect(reading).toContainText("Group identified");
  await load(file);
  await expect(totals.first()).toHaveText("12");
  await by("Readings").click();
  await expect(field("Observation source")).toHaveAttribute("data-value","");
  await by("Tests").click();
  await by("Duplicate test").click();
  await expect(field("Test ID")).toHaveValue("test1");
  await by("Remove").first().click();
  await root.getByRole("navigation",{name:"Tests in plan"}).getByRole("button",{name:/^recovery/}).click();
  await field("Station setup fee").fill("2");
  await shot("tests",".dx-tools");
  await by("Apply tests").click();
  await expect(totals.first()).toHaveText("13");
  await shot("fee");
  await by("Designs").click();
  await root.getByRole("navigation",{name:"Designs in plan"}).getByRole("button",{name:/^monitored/}).click();
  await expect(root.locator('.dx-fields [data-slot="select-trigger"]').first()).toHaveAttribute("data-value","metered");
  await field("Group").fill("separate");
  await shot("designs",".dx-tools");
  await by("Apply designs").click();
  await expect(status).toContainText("No complete plan · 9 of 10 pairs covered");
  await by("All tests").click();
  await expect(root.locator(".dx-name")).toContainText("original / monitored");
  await expect(outcome).toHaveText("Can agree");
  await shot("identical",".dx-name");
  await by("Source").click();
  await field("Experiment source").fill("invalid");
  await by("Apply source").click();
  await expect(root.getByRole("alert")).toContainText("in JSON");
  await field("Experiment source").fill(JSON.stringify(plan.plan));
  await by("Apply source").click();
  await expect(status).toContainText("Minimum verified");
  await by("Readings").click();
  await expect(field("Observation source")).toHaveAttribute("data-value","");
  await by("Back to plan").click();
  await by("Compare responses").click();
  await page.locator(".eq").getByRole("button",{name:"Plan experiments",exact:true}).click();
  await expect(root.locator(".st-header")).toContainText("2 designs · 1 test · 1 station");
  await shot("imported");
  await by("Compare responses").click();
  await expect(page.locator(".eq")).toBeVisible();
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/experiment-"+width+".json",JSON.stringify(evidence));
});