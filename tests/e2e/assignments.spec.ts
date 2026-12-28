import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {expect,test,type Locator} from "@playwright/test";
import {canonical} from "../../integrations/fabric1/assignment.mjs";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("pins skills to a grant, compares a report and rejects stale evidence at "+width,async({page})=>{
  test.setTimeout(155000);
  page.setDefaultTimeout(24000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("api");});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?920:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/settings?view=assignment",{timeout:80000});
  const access=page.getByRole("region",{name:"Tool access",exact:true});
  const app=access.getByRole("region",{name:"Skill assignment",exact:true});
  const button=(name:string,within:Locator=app)=>within.getByRole("button",{name,exact:true});
  const field=app.getByLabel("Find a skill",{exact:true});
  const snap=async(label:string,at?:Locator)=>{
    if(at)await at.evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/assignment-"+width+"-"+label+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await app.locator(".as-grid,.as-options,.as-chosen,.as-result,.as-check,.as-line,.as-report,.as-tools,button,code")
      .evaluateAll(ns=>ns.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(errors).toEqual([]);
  };
  const exportPlan=async(label:string,b:Locator=button("Export assignment"))=>{
    const [file]=await Promise.all([page.waitForEvent("download"),b.click()]);
    const raw=await readFile(await file.path(),"utf8");
    expect(raw).not.toMatch(/ptk_|bearer|tokenHash|workspaceId|authorization|@/i);
    if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/assignment-"+width+"-"+label+".json",raw);
    return JSON.parse(raw);
  };
  await expect(app).toContainText("2 selected");
  await expect(app).toContainText("1 tool · 0 can change data");
  const readings:string[][]=[];
  const observe=async()=>{
    readings.push([await app.locator(".as-result .as-line strong").innerText(),await app.locator(".as-result .as-line>span").innerText(),
      await app.locator(".as-result>code").innerText(),await app.locator(".as-result>p[aria-live]").innerText()]);
  };
  await observe();
  await snap("sheet");
  const read=await exportPlan("read");
  await app.locator(".as-catalog summary").click();
  const catalog=app.getByLabel("Catalog report");
  await catalog.setInputFiles({name:"invalid.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({...read,extra:"untrusted-catalog-instruction"}))});
  await expect(app.getByRole("alert")).toContainText("catalog report from this kit");
  await expect(app).not.toContainText("untrusted-catalog-instruction");
  if(process.env.FABRIC1_CATALOG_FIXTURE){
    await catalog.setInputFiles(process.env.FABRIC1_CATALOG_FIXTURE);
    await expect(app).toContainText("Missing from Manifest · simulate_assembly");
    await app.getByRole("checkbox",{name:"Only matching skills"}).click();
    await field.fill("verify handoffs");
    await expect(app).toContainText("No matching skills.");
    await field.fill("walk a run");
    await expect(app.getByRole("checkbox",{name:"Walk a run"})).toBeVisible();
    await snap("installation",app.locator(".as-catalog"));
    await button("Remove report").click();
    await field.clear();
  }
  await app.locator(".as-catalog summary").click();
  expect(read).toMatchObject({format:"fabric1.assignment.v1",mode:"read",capabilities:["systems:read"],
    skills:["check-stability","verify-handoffs"],mcpTools:["simulate_assembly"],omitted:["save_assembly"]});
  await button("Use exact tools").click();
  await expect(app).toContainText("Matches the selected MCP grant");
  await observe();
  const grant=await exportPlan("grant",button("Export access plan",access));
  expect(grant.allowed).toEqual(read.mcpTools);
  expect(grant.descriptorBytes).toBe(read.descriptorBytes);
  await app.locator(".as-check summary").click();
  const report={format:"fabric1.assignment-check.v1",assignment:createHash("sha256").update(canonical(read)).digest("hex"),
    checkedAt:1800000000000,connection:"Admetos",status:"blocked",scope:"client_filter",required:1,matched:0,missing:[],changed:["simulate_assembly"],requests:1,resultBytes:417};
  const load=(data:unknown)=>app.getByLabel("Assignment report").setInputFiles({name:"check.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
  await load(report);
  await expect(app).toContainText("Changed definitions · simulate_assembly");
  await snap("finding",app.locator(".as-report"));
  await load({...report,changed:["unknown-remote-instruction"]});
  await expect(app.getByRole("alert")).toContainText("exact skills");
  await expect(app).not.toContainText("unknown-remote-instruction");
  await load({...report,status:"matched",connection:"Fabric1",scope:"direct_listing",changed:[],matched:1,extra:0});
  await expect(app).toContainText("Definitions match");
  await button("All steps").click();
  await expect(app).not.toContainText("Definitions match");
  await app.locator(".as-check summary").click();
  await load(report);
  await expect(app.getByRole("alert")).toContainText("exact skills");
  await button("Use exact tools").click();
  await observe();
  const task=await exportPlan("task");
  expect(task.mcpTools).toEqual(["save_assembly","simulate_assembly"]);
  await field.fill("confirm signal");
  await app.getByRole("checkbox",{name:"Confirm signal round"}).click();
  await expect(app).toContainText("launch_project");
  await observe();
  await snap("fleet",app.locator(".as-tools"));
  await button("Use exact tools").click();
  await observe();
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/assignment-"+width+"-values.json",JSON.stringify(readings));
  const fleet=await exportPlan("fleet");
  expect(fleet.mcpTools).toHaveLength(8);
  expect(fleet.capabilities).toEqual(["runs:read","runs:write","systems:design","systems:read"]);
  await button("Clear").click();
  await button("Read only").click();
  await field.fill("report a step");
  await app.getByRole("checkbox",{name:"Report a step"}).click();
  await expect(app.getByRole("alert")).toContainText("No read step");
  await expect(button("Use exact tools")).toHaveCount(0);
  await button("Hide assignment").click();
  await expect(access.locator("tbody tr")).toHaveCount(8);
  expect(errors).toEqual([]);
});
