import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";
import {workspace} from "./schedule-workspace";

for(const width of [1440,390,1024,320])test("limits a Worker pass to one role and rehearses lost and late reports at "+width,async({page})=>{
  const {button}=await workspace(page,width,"example=shifting&view=signals&panel=round");
  test.setTimeout(180000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.name));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  if(width===1024)await page.evaluate(()=>{document.documentElement.classList.remove("dark");localStorage.setItem("theme","light");});
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const ledger=page.getByRole("region",{name:"Signal rounds"});
  const pass=page.getByRole("region",{name:"Worker pass"});
  const report=pass.getByRole("region",{name:"Pass results"});
  const folder=process.env.FABRIC1_SCREENSHOTS;
  const visible:Record<string,string[]>={};
  async function capture(key:string,selector=".sp-panel"){
    await page.locator(selector).first().evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(()=>document.fonts.ready);
    await page.mouse.move(1,1);
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(await page.locator(".sp-options,.sp-panel,.sp-results,.sp-count,.sp-task,.sp-row,.sp-evidence,.sp-export,.sr-heading,.sr-sheet")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className))).toEqual([]);
    visible[key]=await pass.locator(".sp-options strong,.sp-count strong,.sp-export strong,.sp-evidence [role=status],.sp-results>div").allInnerTexts();
    if(folder)await page.screenshot({path:folder+"/pass-"+width+"-"+key+".png",animations:"disabled"});
  }
  const choose=async(label:string,value:string)=>{
    await pass.getByLabel(label,{exact:true}).click();
    await page.getByRole("menuitemradio",{name:value,exact:true}).click();
  };
  const download=async(name:string)=>{
    const [file]=await Promise.all([page.waitForEvent("download"),by(name).click()]);
    return JSON.parse(await readFile(await file.path(),"utf8"));
  };
  const load=async(file:object)=>pass.getByLabel("Dispatch receipt").setInputFiles({
    name:"receipt.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(file))
  });

  await button("Save source").click();
  await button("Draft signal system").click();
  await expect(ledger.locator(".sr-line")).toHaveCount(7);
  await by("Run evaluation").click();
  for(const name of ["Publish this version","Confirm publication"])await by(name).click();
  await page.getByLabel(/^Project input/).fill('{"shift":1.2345678,"priority":0}');
  await by("Start project").click();
  await by("Worker pass").click();
  await expect(pass).toContainText("2 of 2 selected");
  await expect(pass).toContainText("Sample passes cannot run");
  await capture("collect");
  await by("Clear selection").click();
  await expect(by("Rehearse")).toBeDisabled();
  await pass.getByLabel("Include shift").click();
  await choose("Pass duration","1 min");
  await choose("Parallel limit","1");
  const partial=await download("Export pass");
  expect(partial.pass).toMatchObject({environment:"sample",external_action_authorized:false,role:"Collector",
    budgetMicros:10000,concurrency:1,tasks:[{task:"sample1",kind:"collect",attempt:1}]});
  expect(partial.pass.before-partial.pass.issuedAt).toBe(60000);
  expect(JSON.stringify(partial)).not.toMatch(/1\.2345678|control1|control2|rules|priority/);
  await expect(pass).toContainText("Sample pass");
  await capture("export",".sp-export");
  await by("Select ready").click();
  await choose("Pass duration","5 min");
  await choose("Parallel limit","2");
  await choose("Rehearsal case","Lost reply");
  await by("Rehearse").click();
  await expect(report).toContainText("2 of 2 confirmed");
  await capture("lost",".sp-evidence");
  const first=await download("Save receipt");
  expect(first).toMatchObject({calls:5,committedMicros:2000,unresolvedMicros:0,environment:"sample",status:"complete"});
  expect(JSON.stringify(first)).not.toMatch(/1\.2345678|unit|rule|input/);
  await expect(ledger).toContainText("0 / 2 recorded");
  await load(first);
  await expect(report).toContainText("0 of 2 confirmed");
  await load({...first,committedMicros:1});
  await expect(pass.getByRole("alert")).toContainText("from this round");
  await choose("Rehearsal case","Expired lease");
  await by("Rehearse").click();
  await expect(report).toContainText("Check required");
  await capture("late",".sp-evidence");
  const late=await download("Save receipt");
  expect(late.status).toBe("stopped");
  expect(late.unresolvedMicros).toBeGreaterThan(0);
  await pass.getByRole("radio",{name:"Controllers"}).click();
  await expect(pass).toContainText("2 of 4 selected");
  const fixed=await download("Export pass");
  expect(fixed.pass.tasks.map((t:{task:string})=>t.task)).toEqual(["control3","control4"]);
  expect(JSON.stringify(fixed)).not.toMatch(/1\.2345678|sample1|priority|shift/);
  await by("Close pass").click();
  for(const name of ["Collect shift","Collect priority"]){
    await ledger.getByRole("button",{name,exact:true}).click();
    await by("Simulate this task").click();
  }
  await expect(ledger).toContainText("2 / 2 recorded");
  await by("Worker pass").click();
  await expect(pass).toContainText("4 of 4 selected");
  await choose("Parallel limit","4");
  const controller=await download("Export pass");
  expect(controller.pass.tasks).toHaveLength(4);
  expect(controller.pass.role).toBe("Controller");
  await by("Rehearse").click();
  await expect(report).toContainText("4 of 4 confirmed");
  await capture("control");
  const decision=await download("Save receipt");
  expect(decision.status).toBe("complete");
  expect(decision.external_action_authorized).toBe(false);
  await expect(ledger).toContainText("0 / 4 confirmed");
  if(folder)await writeFile(folder+"/pass-"+width+".json",JSON.stringify({visible,partial,first,late,fixed,controller,decision}));
  expect(errors).toEqual([]);
});
