import {expect,test} from "@playwright/test";
import {createHash} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {render,ledger} from "../../src/domain/studio/scale/lean";

for(const width of [1440,390])test("obtains a matching arithmetic certificate for the budget and reopens it at "+width,async({page})=>{
  test.setTimeout(240000);
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const issues:string[]=[];
  page.on("pageerror",e=>issues.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))issues.push(r.url());});
  await page.setViewportSize({width,height:width<600?844:940});
  await page.addInitScript(()=>{if(location.protocol!=="about:")localStorage.setItem("theme","dark");});
  const root=page.locator(".st-scroll.rg");
  const by=(name:string)=>root.getByRole("button",{name,exact:true});
  async function download(label:string){
    const [f]=await Promise.all([page.waitForEvent("download"),by(label).click()]);
    return readFile(await f.path());
  }
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=region&view=scale");
  await expect(by("Budget")).toBeVisible({timeout:75000});
  await by("Budget").click();
  await by("Allocate budget").click();
  await expect(root.locator(".rg-costs")).toContainText("best count costs 19 of 20",{timeout:60000});
  const exported=await download("Export capacity study");
  const report=JSON.parse(exported.toString()).report;
  await by("Method").click();
  const panel=root.locator(".rg-method .rg-focus:visible");
  await expect(panel).toContainText("17 groups and 145 demand totals");
  await panel.evaluate(el=>el.scrollIntoView({block:"center"}));
  expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(caps)await page.screenshot({path:caps+"/joint-"+width+"-proof.png",animations:"disabled"});
  const output=await download("Lean proof");
  const hash=createHash("sha256").update(output).digest("hex");
  expect(output.toString()).toBe(render(ledger(report)));
  expect(output.toString()).toContain("theorem optimal");
  if(caps)await writeFile(caps+"/joint-"+width+".lean",output);
  await root.locator('input[type=file]').setInputFiles({name:"study.json",mimeType:"application/json",buffer:exported});
  await expect(root.locator(".pg-preview")).toBeVisible({timeout:60000});
  await by("Method").click();
  const proof=await download("Lean proof");
  expect(createHash("sha256").update(proof).digest("hex")).toBe(hash);
  expect(issues).toEqual([]);
});
