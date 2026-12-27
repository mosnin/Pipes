import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function workspace(page:Page,width:number,query="example=bursts&view=schedules") {
  const errors:string[]=[];
  test.setTimeout(120000);
  page.setDefaultTimeout(24000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/")) errors.push("unexpected API request");});
  await page.setViewportSize({width,height:width>800?940:844});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?"+query,{timeout:70000});
  const ui=page.locator(".studio"),board=ui.locator(".sg");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:60000});
  const button=(name:string)=>ui.getByRole("button",{name,exact:true});
  const shot=async(key:string,selector:string)=>{
    await ui.locator(selector).first().evaluate(s=>s.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(resolve));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await board.locator(".sg-stream,.sg-score,.sg-orders,.sg-grid,.sg-step,.sg-prefix,.sg-table,.sg-scoreline,.sg-branch,.sg-fields,.sg-forks,.sg-lines,.sg-retain,.sg-filters,.sg-settings,.sg-main,.st-header,.sg-counter,.pr-order,.pr-choose,.dp,.dp-table,.dp-trade,.dp-graph,.dp-walk,.dp-path,.dp-branches,.dp-review,.dp-controls,.dp-nest")
      .evaluateAll(rows=>rows.filter(r=>r.clientWidth && r.scrollWidth>r.clientWidth+2).map(r=>r.className));
    expect(wide).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/schedules-"+key+"-"+width+".png",animations:"disabled"
    });
  };
  const download=async(name:string)=>{
    const pending=page.waitForEvent("download");
    await button(name).click();
    return JSON.parse(await readFile(await (await pending).path(),"utf8"));
  };
  return {button,ui,board,shot,download};
}
