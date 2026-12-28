import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";
import {workspace} from "./schedule-workspace";

for(const width of [1440,390,1024,320])test("collects one report per signal and separates confirmations and model review at "+width,async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  const manual=width===1440,confirm=width===390,decline=width===1024;
  const {button,shot}=await workspace(page,width,"example=shifting&view=signals&panel=round");
  test.setTimeout(190000);
  if(decline)await page.evaluate(()=>{document.documentElement.classList.remove("dark");localStorage.setItem("theme","light");});
  const dir=process.env.FABRIC1_SCREENSHOTS;
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  const ledger=page.getByRole("region",{name:"Signal rounds"});
  const inspector=page.getByRole("region",{name:"Selected task"});
  const logs:Record<string,string[]>={};
  async function capture(stage:string,selector=".sr-ledger"){
    await page.locator(selector).first().evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(r));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await page.locator(".sr-ledger,.sr-line,.sr-grid,.sr-heading,.sr-totals,.sr-preview,.sr-facts,.sr-sheet")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    logs[stage]=await ledger.locator(".sr-totals strong,.sr-line strong,.sr-grid>span").allInnerTexts();
    if(dir)await page.screenshot({path:dir+"/round-"+width+"-"+stage+".png",animations:"disabled"});
  }
  await expect(page.getByRole("region",{name:"Signal project"})).toContainText("7 tasks");
  await shot("round-source",'[aria-label="Signal project"]');
  await button("Save source").click();
  await button("Draft signal system").click();
  await expect(ledger.locator(".sr-line")).toHaveCount(7);
  await expect(ledger).toContainText("11607/140");
  await capture("design");
  await field("Category combination").click();
  await page.getByRole("menuitemradio",{name:"1 · 0",exact:true}).click();
  await expect(ledger).toContainText("22549/280");
  await capture("test");
  expect(logs.test).not.toEqual(logs.design);
  await by("Graph").click();
  await expect(page.getByRole("region",{name:"Task dependencies"})).toBeVisible();
  await by("Signals").click();
  await expect(by("Start project")).toHaveCount(0);
  await by("Run evaluation").click();
  await expect(page.getByText("Observation lifetime",{exact:true})).toBeVisible();
  await expect(page.getByText("P05 time left at review",{exact:true})).toBeVisible();
  for(const action of ["Publish this version","Confirm publication"])await by(action).click();
  if(decline)await by("Use upper bounds").click();
  else await page.getByLabel(/^Project input/).fill('{"shift":1.2345678,"priority":0}');
  await by("Start project").click();
  await expect(ledger).toContainText("0 / 2 recorded");
  await capture("launched");
  if(manual){
    await ledger.getByRole("button",{name:"Collect shift",exact:true}).click();
    await by("Claim task").click();
    await expect(by("Record reading")).toBeDisabled();
    await field("Reading").fill("1.2345678");
    await field("Evidence reference").fill("meter_1");
    await field("Actual cost (USD)").fill("0.001");
    await capture("collect",".cloud-panel .cloud-form");
    await by("Record reading").click();
    await expect(ledger).toContainText("1 / 2 recorded");
    await ledger.getByRole("button",{name:"Collect priority",exact:true}).click();
    await by("Simulate this task").click();
    await expect(ledger).toContainText("2 / 2 recorded");
    await ledger.getByRole("button",{name:"Confirm east.queue.local",exact:true}).click();
    await expect(by("Claim task")).toBeDisabled();
    await expect(inspector).toContainText("needs another identity");
    await expect(inspector).not.toContainText("1.2345678");
    await capture("reviewer");
  }
  if(confirm){
    for(const name of ["Collect shift","Collect priority"]){
      await ledger.getByRole("button",{name,exact:true}).click();
      await by("Simulate this task").click();
      await expect(ledger).toContainText(name==="Collect shift"?"1 / 2 recorded":"2 / 2 recorded");
    }
    await ledger.getByRole("button",{name:"Confirm east.queue.local",exact:true}).click();
    await by("Claim task").click();
    await expect(inspector).toContainText("Modeled command");
    await expect(by("Confirm command")).toBeDisabled();
    await field("Evidence reference").fill("sample_sample1_1");
    await expect(inspector).toContainText("already been used");
    await field("Evidence reference").fill("rule_1");
    await capture("confirm",".cloud-panel .cloud-form");
    await by("Confirm command").click();
    await expect(ledger).toContainText("1 / 4 confirmed");
  }
  await by("Simulate team").click();
  await expect(ledger).toContainText("Review due");
  await expect(ledger).toContainText("4 / 4 confirmed");
  await ledger.getByRole("button",{name:"Review the complete signal round",exact:true}).click();
  await expect(by("Approve")).toBeDisabled();
  if(manual||confirm)await expect(inspector).toContainText("separate reviewer");
  await field("Decision notes").fill(decline?"Insufficient evidence":"Verified receipts and hold.");
  await expect(by("Approve")).toBeEnabled();
  await capture("review");
  await by(decline?"Reject":"Approve").click();
  await expect(ledger).toContainText(decline?"Stopped":"Reviewed");
  await capture("final");
  const download=page.waitForEvent("download");
  await by("Export round").click();
  const row=JSON.parse(await readFile(await (await download).path(),"utf8"));
  expect(row).toMatchObject({format:"fabric1.signal-round.v1",key:decline?"c11":"c10",approved:!decline,
    complete:true,external_action_authorized:false,hold:.25,status:decline?"failed":"completed"});
  if(!decline)expect(row.total).toBe("22549/280");
  expect(row.receipts).toHaveLength(2);
  expect(row.decisions.map((d:{key:string})=>d.key)).toEqual(decline?["11","11","*","*"]:["10","10","*","*"]);
  expect(new Set([...row.receipts,...row.decisions].map(r=>r.evidence)).size).toBe(6);
  expect(JSON.stringify(row)).not.toContain("1.2345678");
  expect(row).not.toHaveProperty("input");
  expect(row.records).toBe("consistent");
  expect(row.reference).toMatch(/^fra_[a-f0-9]{64}$/);
  const compare=async(input:unknown)=>{
    const event=page.waitForEvent("filechooser");
    await by("Compare export").click();
    await (await event).setFiles({name:"round.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(input))});
  };
  await compare(row);
  await expect(ledger).toContainText("Export matches this revision");
  await compare({...row,total:"0"});
  await expect(ledger).toContainText("Different record");
  expect(errors).toEqual([]);
  if(dir)await writeFile(dir+"/round-"+width+".json",JSON.stringify({logs,row}));
});
