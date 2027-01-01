import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";
import {workspace} from "./schedule-workspace";
import {matchObservation,openObservation} from "../../integrations/fabric1/observations.mjs";

for(const width of [1440,390,1024,320])test("checks a private observer order and reconciles a lost receipt at "+width,async({page})=>{
  test.setTimeout(165000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/")||r.method()==="POST")errors.push("network");});
  const {button}=await workspace(page,width,"example=transfer&view=transition&panel=handoff");
  const dir=process.env.FABRIC1_SCREENSHOTS;
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const job=page.getByRole("region",{name:"Observer orders"});
  const panel=page.getByRole("region",{name:"Selected task"});
  const drills=job.getByRole("region",{name:"Failure rehearsal"});
  const verify=job.getByRole("region",{name:"Compare records"});
  const data:Record<string,string[][]>={};
  if(width===1024)await page.evaluate(()=>{document.documentElement.classList.remove("dark");localStorage.setItem("theme","light");});
  async function capture(id:string,selector:string){
    await job.locator(selector).first().evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await job.locator(".ob-grid,.th-stats,.ob-verdict,.ob-intro,.ob-actions,.ob-files,.ob-drills,.th-line")
      .evaluateAll(ns=>ns.filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    data[id]=await job.locator(".th-stats,button.ob-grid,.ob-verdict").evaluateAll(rows=>rows.map(r=>Array.from(r.children,c=>
      r.classList.contains("ob-verdict")?c.textContent??"":c.lastChild?.textContent??"")));
    if(dir)await page.screenshot({path:dir+"/observer-"+width+"-"+id+".png",animations:"disabled"});
  }
  async function download(name:string){
    const file=page.waitForEvent("download");
    await by(name).click();
    return JSON.parse(await readFile(await (await file).path(),"utf8"));
  }
  async function compare(...files:unknown[]){
    await verify.locator('input[type="file"]').setInputFiles(files.map((value,i)=>({
      name:"ref"+i+".json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))
    })));
  }
  await button("Save source").click();
  await button("Draft handoff system").click();
  for(const action of ["Run evaluation","Publish this version","Confirm publication"])await by(action).click();
  await page.getByLabel(/^Project input/).fill("Do not share this input");
  await by("Start project").click();
  await expect(page.getByText("Use a JSON object of sample durations or leave the input blank.")).toBeVisible();
  await page.getByLabel(/^Project input/).fill(JSON.stringify({"east.moved":1,"west.moved":1}));
  await by("Start project").click();
  await by("Observers").click();
  await expect(job).toContainText("Sample workspace");
  await job.getByRole("button",{name:"Order lifetime"}).click();
  await page.getByRole("menuitemradio",{name:"3 min",exact:true}).click();
  await by("Prepare order").click();
  await expect(drills.locator("button.ob-grid")).toHaveCount(6);
  await capture("order",".ob-intro");
  await expect(drills.getByText(/Setting 1$/, {exact:false})).toBeVisible();
  await expect(drills).not.toContainText("Setting 1 1");
  const file=await download("Save order");
  const {order}=await openObservation(file);
  expect(order.environment).toEqual("sample");
  expect(order.before-order.issuedAt).toBe(180000);
  expect(order.subject.path).toBe("east.moved");
  const subject=await download("Save lookup");
  expect(subject).toEqual(order.subject);
  for(const name of ["value","issued","earliest","latest","secret","input","instructions","before","cap"])
    expect(subject).not.toHaveProperty(name);
  expect(JSON.stringify(file)).not.toContain("west.moved");
  await by("Lost reply").click();
  await expect(drills).toContainText("without paying again");
  await by("Unknown receipt").click();
  await expect(drills).toContainText("Both replies went missing");
  await capture("loss",".ob-grid[aria-pressed=true]");
  const receipt=await download("Save sample receipt"),record=await download("Save sample record");
  expect(await matchObservation(file,receipt,record)).toMatchObject({status:"check",calls:3,unresolvedMicros:5000,committedMicros:0});
  await compare(file,{...receipt,unresolvedMicros:0});
  await expect(verify.getByRole("alert")).toContainText("original order");
  await compare(receipt,file,{...record,arrived:record.arrived+1});
  await expect(verify.getByRole("alert")).toContainText("differs");
  await compare(record,receipt,file);
  await expect(verify).toContainText("Source record matches");
  await expect(verify).toContainText("No matching project record yet");
  await capture("check",".ob-files:last-child");
  await expect(panel.getByRole("button",{name:"Claim task"})).toBeEnabled();
  await by("Handoff").click();
  await by("Observe east.moved, seat 1").click();
  await by("Claim task").click();
  await by("Fill example").click();
  await page.getByLabel("Completion tick",{exact:true}).fill(String(record.arrived));
  await page.getByLabel("Evidence reference",{exact:true}).fill(record.evidence);
  await page.getByLabel("Actual cost (USD)",{exact:true}).fill("0.001");
  await by("Record observation").click();
  await expect(page.getByRole("region",{name:"Handoff timeline"})).toContainText("0 → 1");
  await by("Observe east.moved, seat 1").click();
  await by("Observers").click();
  await expect(by("Prepare order")).toHaveCount(0);
  await compare(file,receipt);
  await expect(verify).toContainText("Project evidence matches");
  await expect(verify).toContainText("Task charged $0.001");
  await capture("matched",".ob-files:last-child");
  await by("Handoff").click();
  await by("Inspect review 1").click();
  await expect(by("Approve review")).toBeDisabled();
  expect(errors).toEqual([]);
  if(dir)await writeFile(dir+"/observer-"+width+".json",JSON.stringify({data,order,record,receipt}));
});
