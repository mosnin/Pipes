import {expect,test,type Page} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

async function openReview(page:Page,width:number,panel:string){
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.setViewportSize({width,height:width<800?844:958});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  const base=process.env.FABRIC1_PREVIEW??"/preview";
  await page.goto(base+"#/studio?example=drift&view=continuous&panel="+panel,{waitUntil:"domcontentloaded",timeout:90000});
  const root=page.locator(".st-scroll.ct");
  const by=(name:string)=>root.getByRole("button",{name,exact:true});
  const ready=()=>expect(root).toHaveAttribute("aria-busy","false",{timeout:72000});
  const file=root.locator("input[type=file]");
  const status=root.locator(".ct-status");
  const shot=async(label:string,focus?:string)=>{
    await page.evaluate(()=>document.fonts.ready);
    await page.mouse.move(0,0);
    if(focus)await root.locator(focus).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>el.scrollTop=0);
    const sizes=await root.evaluate(el=>[document.documentElement.scrollWidth-innerWidth,el.scrollWidth-el.clientWidth,
      ...[...el.querySelectorAll(".ct-flow,.ct-edit,.ct-detail,.ct-output,.ct-layout,.ct-left,.ct-right")].map(x=>x.scrollWidth-x.clientWidth)]);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/continuous-"+label+"-"+width+".png"});
  };
  await ready();
  return {root,by,ready,file,status,shot};
}

for(const width of [1440,390,1024,320])test("refines an aliased rotation, replays a crossing and checks the export at "+width,async({page})=>{
  test.setTimeout(200000);
  const {root,by,ready,file,status,shot}=await openReview(page,width,"alias");
  await expect(status).toContainText("Unresolved");
  await shot("between");
  await by("Refine bounds").click();
  await ready();
  await expect(status).toContainText("Limit crossed");
  await expect(status).toContainText("2 passes");
  await shot("refined");
  const inspect=root.getByRole("slider",{name:"Inspect time"});
  await by("First crossing").click();
  await expect(inspect).toHaveValue("1");
  await inspect.press("ArrowRight");
  await expect(inspect).toHaveValue("2");
  await by("Replay input").click();
  await by("Play input").click();
  await ready();
  await expect(root.locator(".ct-detail")).toContainText("Outside at");
  await expect(root.locator(".ct-detail")).toContainText("Add 1");
  await shot("replay",".ct-detail");
  await by("Record").click();
  const fetch=async(label:string)=>{
    const promised=page.waitForEvent("download");
    await by(label).click();
    const file=await promised;
    return readFile(await file.path());
  };
  const content=await fetch("Download JSON");
  const record=JSON.parse(content.toString());
  expect(record.search.passes.map((x:{intervals:number})=>x.intervals)).toEqual([4,8]);
  expect(record.checks[0].firstViolation.side).toBe("low");
  expect((await fetch("Intervals CSV")).toString().trim().split("\n")).toHaveLength(9);
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/continuous-"+width+".json",content);
  await shot("evidence",".ct-detail");
  await file.setInputFiles({name:"saved.json",mimeType:"application/json",buffer:content});
  await ready();
  await expect(root.getByRole("status")).toContainText("Matched");
  await file.setInputFiles({name:"altered.json",mimeType:"application/json",buffer:Buffer.from(content.toString().replace('"violation"','"safe"'))});
  await ready();
  await expect(root.getByRole("alert")).toContainText("does not match");
  await expect(root.locator(".ct-result")).toHaveCount(0);
  await by("Check limits").click();
  await ready();
  await expect(status).toContainText("Limit crossed");
  await shot("restored");
  if(width===390||width===1440){
    await by("Narrow time").click();
    await ready();
    await expect(root.locator(".ct-detail")).toContainText("1.27627202");
    await expect(root.locator(".ct-detail")).toContainText("1.28854386");
    await by("Record").click();
    await expect(root.locator(".ct-detail")).toContainText("Time window narrowed");
    const packet=JSON.parse((await fetch("MLflow metrics")).toString());
    expect(packet.format).toBe("fabric1.continuous-metrics.v1");
    expect(packet.passes.at(-1)[0]).toBe(1024);
    await shot("narrow",".ct-detail");
  }
});

for(const width of [1440,390])test("replays both sides of a continuous rate threshold and invalidates results at "+width,async({page})=>{
  test.setTimeout(190000);
  const {root,by,ready,status,shot}=await openReview(page,width,"rates");
  await expect(status).toContainText("Limit crossed");
  await shot("rate");
  await by("Record").click();
  await expect(root.locator(".ct-detail")).toContainText("Common rate multiplier");
  await shot("multiplier",".ct-detail");
  await by("Replay").click();
  await root.getByRole("button",{name:"Replay input",exact:true}).click();
  await page.getByRole("menuitemradio",{name:"Rate threshold"}).click();
  const multiplier=root.getByLabel("Rate multiplier",{exact:true});
  await multiplier.fill("0.982471");
  await by("Play input").click();
  await ready();
  await expect(root.locator(".ct-detail")).toContainText("Outside at 12");
  await shot("crossing",".ct-detail");
  await multiplier.fill("0.9824695");
  await expect(root.locator(".ct-detail")).not.toContainText("Outside at 12");
  await by("Play input").click();
  await ready();
  await expect(root.locator(".ct-detail")).toContainText("No confirmed crossing");
  if(width<816)await by("Conditions").click();
  await by("Rates").click();
  await root.getByLabel("Channel",{exact:true}).first().fill("wind");
  await expect(root.locator(".ct-result")).toHaveCount(0);
  await root.getByLabel("Channel",{exact:true}).last().fill("wind");
  await root.getByLabel("Signed rate",{exact:true}).first().fill("-0.6");
  await shot("rates",".ct-setup");
  await by("Check limits").click();
  await ready();
  await expect(status).toContainText("4 of 4 outputs cleared");
  await by("Record").click();
  await expect(root.locator(".ct-detail")).toContainText("All future times covered");
  await shot("clear",".ct-detail");
});
