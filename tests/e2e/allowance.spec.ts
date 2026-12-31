import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("prices one or every replacement and replays the first rejected unit at "+width,async({page})=>{
  test.setTimeout(280000);
  const errors:string[]=[];
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:958});
  const root=page.locator(".st-scroll:has(.allow-layout)");
  const panel=root.locator(".allow-layout");
  const amount=panel.locator("input[type=number]");
  const result=panel.locator(".st-reading");
  const by=(name:string)=>panel.getByRole("button",{name,exact:true});
  const top=(name:string)=>page.locator(".st-scroll").getByRole("button",{name,exact:true});
  const choose=async(label:string, name:string)=>{
    await panel.getByLabel(label,{exact:true}).click();
    await page.getByRole("menuitemradio",{name,exact:true}).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  };
  async function shot(id:string,focus=false){
    await page.mouse.move(0,0);
    if(focus)await result.evaluate(el=>el.parentElement!.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>{el.scrollTop=0;});
    const info=await root.evaluate(el=>{
      const text=(s:string)=>Array.from(el.querySelectorAll<HTMLElement>(s)).map(v=>v.innerText.trim());
      return {title:text(".allow-layout h3"),reading:text(".st-reading"),notes:text(".allow-layout p"),
        rows:text(".allow-evidence td"),chart:text(".allow-profile span"),line:el.querySelector(".allow-curve")?.getAttribute("d"),
        width:[el.scrollWidth,el.clientWidth,document.documentElement.scrollWidth],
        overflow:Array.from(el.querySelectorAll<HTMLElement>(".allow-layout,.allow-profile,.allow-evidence,.allow-evidence table,.allow-evidence td,.st-block"))
          .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className+" "+e.clientWidth+" / "+e.scrollWidth)};
    });
    expect(info.width[0]).toBeLessThanOrEqual(info.width[1]+1);
    expect(info.width[2]).toBeLessThanOrEqual(width+1);
    expect(info.overflow).toEqual([]);
    expect(info.line).toMatch(/^M0,[\d.]+ L600,[\d.]+$/);
    evidence[id]=info;
    if(caps)await page.screenshot({path:caps+"/allowance-"+width+"-"+id+".png",animations:"disabled"});
  }
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=regions&view=capacity&panel=allowance",{timeout:90000});
  await expect(result).toContainText("1,562",{timeout:80000});
  await expect(panel).toContainText("32 installations");
  await expect(panel).toContainText("50,016");
  await amount.fill("1550");
  await expect(panel.locator(".allow-probe")).toContainText("49,600");
  await shot("fleet",width<500);
  await by("Next").click();
  await expect(panel.locator("tbody td").first()).toHaveText("east.unit1");
  await by("Constraints").click();
  await expect(panel.locator("tbody td")).toHaveText(["32","0","1,562"]);
  await by("Installations").click();
  await expect(panel.locator("tbody tr")).toHaveCount(8);
  await by("First over").click();
  const [file]=await Promise.all([page.waitForEvent("download"),by("Export JSON").click()]);
  const bytes=await readFile(await file.path());
  const report=JSON.parse(bytes.toString());
  expect(report.result).toMatchObject({maximum:1562,rejected:{peak:50016,copies:32},probe:{peak:49600}});
  if(caps)await writeFile(caps+"/allowance-"+width+".report.json",bytes);
  const [source]=await Promise.all([page.waitForEvent("download"),by("Export Lean").click()]);
  expect(await readFile(await source.path(),"utf8")).toContain("Covers system 50000 x ↔ x ≤ 1562");
  if(caps)await source.saveAs(caps+"/allowance-"+width+".lean");
  await choose("Apply to","This installation");
  await expect(result).toContainText("19,000");
  await expect(panel).toContainText("31,000 fixed + 1 × 19,001 = 50,001");
  await shot("single",width<500);
  await choose("Apply to","All copies (32)");
  await choose("Allowance","Add to current demand");
  await expect(result).toContainText("562");
  await expect(panel.locator(".allow-probe")).toContainText("81,600");
  await shot("increase",width<500);
  await amount.fill("-1");
  await expect(panel.getByRole("alert")).toContainText("whole number");
  await expect(by("Export JSON")).toBeDisabled();
  await panel.locator("input[type=file]").setInputFiles({name:"report.json",mimeType:"application/json",buffer:bytes});
  await expect(panel.getByRole("status")).toContainText("Rechecked");
  await expect(result).toContainText("1,562");
  await top("All reservations").click();
  await expect(page.getByRole("heading",{name:"Resource limits"})).toBeVisible();
  await top("Replacement limits").click();
  await expect(result).toContainText("1,562");
  if(caps)await writeFile(caps+"/allowance-"+width+".display.json",JSON.stringify(evidence));
  expect(errors).toEqual([]);
});
