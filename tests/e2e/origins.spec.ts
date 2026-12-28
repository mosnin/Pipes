import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function origin(page:Page,width:number){
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("unexpected API request");});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?930:855});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=water&view=origins",{timeout:90000});
  const ui=page.locator(".studio"),app=ui.locator(".so");
  const button=(name:string)=>ui.getByRole("button",{name,exact:true});
  const field=(name:string)=>ui.getByLabel(name,{exact:true});
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:60000});
  await expect(button("Origins")).toHaveAttribute("aria-pressed","true");
  await expect(app.locator(".so-range h2")).toContainText("4,997.");
  async function shot(note:string){
    await page.evaluate(()=>document.fonts.ready);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/origin-"+width+"-"+note+".png"});
    const bad=await ui.locator(".sb-work,.sb-select,.sb-times,.so,.so-range,.so-line,.so-pick,.so-items,.so-record,.so-ports,.so-plot").evaluateAll(
      els=>els.filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className));
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(bad).toEqual([]);
  }
  async function download(name:string){
    const ready=page.waitForEvent("download");
    await button(name).click();
    return readFile(await (await ready).path(),"utf8");
  }
  return {app,ui,button,field,shot,download};
}
for(const width of [1440,390,1024,320])test("checks origin limits, reroutes opening inventory and isolates later supply at "+width,async({page})=>{
  const {ui,app,button,field,shot,download}=await origin(page,width);
  await shot("total");
  const chart=app.getByRole("slider",{name:"Origin history"});
  await chart.press("Home");
  await expect(chart).toHaveAttribute("aria-valuenow","0");
  await chart.press("PageUp");
  await expect(chart).toHaveAttribute("aria-valuenow","10");
  await chart.press("End");
  await expect(chart).toHaveAttribute("aria-valuenow","960");
  await button("Limits").click();
  const table=app.getByRole("table");
  await expect(table).toContainText("within:receive/transfer");
  await button("Minimum").click();
  await expect(table).toContainText("to:close/source.volume");
  await shot("limits");
  await button("All exits").click();
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(table.locator("tbody tr[data-chosen=true]")).toContainText("direct/supply");
  if(width===1440){
    const result=JSON.parse(await download("Export trace"));
    expect(result.format).toBe("fabric1.origins.v1");
    expect(result.result.minimum).toBeCloseTo(4997.85,7);
    expect(result.result.maximum).toBeCloseTo(7749.341946,4);
    expect(result.result.history.minimum).toHaveLength(961);
    const proof=await download("Lean certificate");
    expect(proof.split("\n").slice(0,2)).toEqual([result.format,result.id]);
    const lines=proof.trimEnd().split("\n");
    const {createHash}=await import("node:crypto");
    const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
    const blocks:string[]=[];
    for(let i=4;i<lines.length;i+=4096)blocks.push(digest(lines.slice(i,i+4096).map(line=>line.split(" ").slice(0,3).join(" ")+"\n").join("")));
    expect(result.ledger).toBe("fl_"+digest(lines[0]+"\n"+lines[2]+"\n"+blocks.join("")));
    const masks=lines.slice(4).map(s=>{const cols=s.split(" ");return Number(cols[3])+2*Number(cols[4]);}).join("");
    const gate=({first,keys,last}:{first:number;keys:string[];last:number})=>({first,keys,last});
    expect(result.id).toBe("fo_"+digest(JSON.stringify([result.format,result.balance,result.ledger,
      gate(result.result.input),gate(result.result.output),masks])));
    if(process.env.FABRIC1_WATER_CERTIFICATE){
      const copy=await readFile(process.env.FABRIC1_WATER_CERTIFICATE,"utf8");
      expect(proof.split("\n")[1]===copy.split("\n")[1]).toBe(proof===copy);
    }
    const file=field("Select origin certificate");
    const attach=async(text:string)=>file.setInputFiles({name:"origin.txt",mimeType:"text/plain",buffer:Buffer.from(text)});
    await attach(proof);
    await expect(app).toContainText("Matches this calculation.");
    await attach(proof.replace(result.id,"fo_"+"0".repeat(64)));
    await expect(app).toContainText("Mismatch.");
  }
  await button("Group and time for input").click();
  await button("Include open/source.volume").click();
  await expect(button("Include open/source.volume")).toHaveAttribute("aria-pressed","true");
  await shot("choose");
  await button("Trace selection").click();
  await expect(app.locator(".so-middle")).toContainText("11,680");
  await button("Group and time for input").click();
  await button("Include open/source.volume").click();
  await field("Balance input start").fill("24");
  await field("Balance input start").blur();
  await button("Trace selection").click();
  await expect(app.locator(".so-middle")).toContainText("4,440");
  await button("Group and time for output").click();
  await field("Balance output end").fill("24");
  await field("Balance output end").blur();
  await button("Trace selection").click();
  await expect(app.locator(".so-range h2")).toHaveText(/^0 /);
  await expect(app.locator(".so-range")).toContainText("Output 4,200");
  await button("Histories").click();
  await ui.locator(".sb-work").evaluate(el=>el.scrollTop=0);
  await shot("later");
  await button("Diagram").click();
  await expect(app).toHaveCount(0);
  await button("Origins").click();
  await expect(chart).toBeVisible();
});
