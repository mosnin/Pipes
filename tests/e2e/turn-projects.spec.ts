import {expect,test} from "@playwright/test";
import {readFile} from "node:fs/promises";
import {workspace} from "./schedule-workspace";

for(const width of [1440,390,1280,320])test("moves a dispatch policy into a reviewed project at "+width,async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  const fleet=width===320,manual=width===1440,decline=width===1280;
  const {button,shot}=await workspace(page,width,fleet?undefined:"example=shifts&view=schedules");
  test.setTimeout(168000);
  if(decline)await page.evaluate(()=>{document.documentElement.classList.remove("dark");localStorage.setItem("theme","light");});
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const ledger=page.getByRole("region",{name:"Turn ledger"});
  const inspector=page.getByRole("region",{name:"Selected task"});
  async function capture(stage:string,selector=".tr-ledger"){
    await page.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(res=>requestAnimationFrame(res));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const excess=await page.locator(".tr-ledger,.tr-line,.tr-heading,.tr-pick,.tr-options,.tr-summary").evaluateAll(
      rows=>rows.filter(r=>r.clientWidth&&r.scrollWidth>r.clientWidth+2).map(r=>[r.className,r.scrollWidth-r.clientWidth]));
    expect(excess).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/turns-"+stage+"-"+width+".png",animations:"disabled"});
  }
  await button(fleet?"Run 64 schedules":"Run 16 schedules").click();
  await button("Dispatch policy").click();
  await button("Save source").click();
  await button("Record experiment").click();
  await expect(button("Draft turn system")).toBeEnabled();
  await shot("handoff",'[aria-label="Dispatch project"]');
  await button("Draft turn system").click();
  await expect(page.getByRole("region",{name:"Dispatch source"})).toContainText(fleet?"64 orders":"6 / 16 orders");
  await expect(ledger).toContainText(fleet?"6 turns":"4 turns");
  await capture("draft");
  await by("Graph").click();
  await expect(page.getByRole("region",{name:"Task dependencies"})).toBeVisible();
  await by("Turns").click();
  await expect(by("Start project")).toHaveCount(0);
  for(const step of ["Run evaluation","Publish this version","Confirm publication"])await by(step).click();
  if(!fleet)await page.getByLabel(/^Project input/).fill("A??B");
  await by("Start project").click();
  await expect(by("Claim task")).toBeEnabled();
  if(manual){
    await by("Claim task").click();
    await expect(by("Record turn")).toBeDisabled();
    await by("Choose A").click();
    await page.getByLabel("Evidence reference",{exact:true}).fill("doc_1");
    await page.getByLabel("Actual cost (USD)",{exact:true}).fill("0.001");
    await capture("choose",".tr-pick");
    await by("Record turn").click();
    await expect(ledger).toContainText("Prefix A");
    await expect(by("Claim task")).toBeDisabled();
    await expect(inspector).toContainText("needs another identity");
    await expect(inspector).not.toContainText("A??B");
    await expect(ledger.locator("button.tr-line").nth(1).locator(".tr-options")).toHaveText("×2");
    await capture("progress");
  }
  await by("Simulate team").click();
  await expect(by("Approve")).toBeVisible();
  await expect(by("Approve")).toBeDisabled();
  await expect(ledger).toContainText("Held for review");
  await expect(ledger).toContainText(fleet?"6 / 6 turns":"4 / 4 turns");
  if(manual)await expect(inspector).toContainText("separate reviewer");
  await page.getByLabel("Decision notes",{exact:true}).fill(decline?"No reference found.":"Reviewed all sample references.");
  await expect(by("Approve")).toBeEnabled();
  await capture("review",".tr-summary");
  await by(decline?"Reject":"Approve").click();
  await expect(ledger).toContainText(decline?"Rejected":"Released");
  const download=page.waitForEvent("download");
  await by("Export ledger").click();
  const row=JSON.parse(await readFile(await (await download).path(),"utf8"));
  expect(row).toMatchObject({format:"fabric1.turn-record.v1",released:!decline,reviewState:decline?"rejected":"done",remaining:1});
  if(!fleet){
    expect(row.sequence).toMatch(/^AB[AB]B$/);
    expect(row.rows[1]).toMatchObject({owner:"dispatcher",choices:[[1,2]],lane:1,kept:2});
    expect(row.order).toBe(row.sequence[2]==="A"?10:14);
  }
  if(manual)expect(row.rows[0]).toMatchObject({evidence:"doc_1",costMicros:1000});
  expect(row.rows).toHaveLength(row.slots);
  expect(new Set(row.rows.map((r:{evidence:string})=>r.evidence)).size).toBe(row.slots);
  expect(row).not.toHaveProperty("input");
  await capture("result");
});
