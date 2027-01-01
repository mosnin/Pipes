import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";
import {workspace} from "./schedule-workspace";

for(const width of [1440,390,1024,320])test("uses an observed delay to select a handoff and holds unsafe findings at "+width,async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  test.setTimeout(187000);
  const {button,shot}=await workspace(page,width,"example=transfer&view=transition&panel=handoff");
  const manual=width===1440,miss=width===1024,reject=width===320;
  if(miss)await page.evaluate(()=>{document.documentElement.classList.remove("dark");localStorage.setItem("theme","light");});
  const ticks=manual||reject?3:miss?2:1;
  const dir=process.env.FABRIC1_SCREENSHOTS;
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const field=(name:string)=>page.getByLabel(name,{exact:true});
  const ledger=page.getByRole("region",{name:"Handoff timeline"});
  const region=page.getByRole("region",{name:"Handoff project"});
  const logs:Record<string,string[]>={},bars:Record<string,string[][]>={};
  const download=async()=>{
    const done=page.waitForEvent("download");
    await by("Export reviewed history").click();
    const text=await readFile(await (await done).path(),"utf8");
    for(const key of ["evidence","ticket","example_","meter_","user:","sample_","worker:"])expect(text).not.toContain(key);
    return JSON.parse(text);
  };
  async function capture(stage:string,selector=".th-ledger"){
    await page.locator(selector).first().evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await page.locator(".th-ledger,.th-line,.th-stats,.th-row,.th-block,.th-copy,.th-export,.th-detail,.th-fields,.arrival-branch,.handoff-panel")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    logs[stage]=await ledger.locator(".th-stats strong,.th-sub span,.th-row strong,.th-copy strong").allInnerTexts();
    bars[stage]=await ledger.locator(".th-track i").evaluateAll(ns=>ns.map(n=>[n.className,(n as HTMLElement).style.left,(n as HTMLElement).style.width]));
    if(dir)await page.screenshot({path:dir+"/handoff-"+width+"-"+stage+".png",animations:"disabled"});
  }
  await expect(region).toContainText("4 tasks · 2 reviews");
  await region.getByRole("button",{name:"Dispatch rule"}).click();
  await page.getByRole("menuitemradio",{name:"Fixed times",exact:true}).click();
  await expect(region).toContainText("no verified timetable");
  await expect(button("Save source")).toHaveCount(0);
  await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  await region.getByRole("button",{name:"Dispatch rule"}).press("Enter");
  await page.getByRole("menuitemradio",{name:"After observation",exact:true}).click();
  await shot("handoff-source",'[aria-label="Handoff project"]');
  logs.source=await region.locator(".arrival-branch>*:not(small),dd").allInnerTexts();
  await button("Save source").click();
  await button("Draft handoff system").click();
  await expect(ledger.locator("button.th-row")).toHaveCount(4);
  await expect(ledger).toContainText("4, 5, 6");
  await capture("design");
  await by("Graph").click();
  await expect(page.getByRole("region",{name:"Task dependencies"})).toBeVisible();
  await by("Handoff").click();
  await expect(by("Start project")).toHaveCount(0);
  for(const action of ["Run evaluation","Publish this version","Confirm publication"])await by(action).click();
  await page.getByLabel(/^Project input/).fill(JSON.stringify({"east.moved":ticks}));
  await by("Start project").click();
  await expect(ledger).toContainText("0 / 2");
  await capture("start");
  if(manual) {
    await by("Observe east.moved, seat 1").click();
    await by("Claim task").click();
    await expect(by("Record observation")).toBeDisabled();
    await by("Fill example").click();
    await expect(field("Observed launch tick")).toHaveValue("0");
    await field("Completion tick").fill(String(ticks));
    await field("Evidence reference").fill("meter_1");
    await field("Actual cost (USD)").fill("0.001");
    await capture("collect",".th-fields");
    await by("Record observation").click();
  }else await by("Simulate team").click();
  await expect(ledger).toContainText("0 → "+ticks);
  await by("Inspect review 1").click();
  await expect(by("Approve review")).toBeDisabled();
  await by("Fill example").click();
  await expect(field("Review tick")).toHaveValue(String(ticks+1));
  await field("Measured reading").fill("4");
  await field("Evidence reference").fill(manual?"meter_1":"sample_observe_0_0_1");
  await expect(by("Approve review")).toBeDisabled();
  await field("Evidence reference").fill("east_review");
  await capture("review",".th-fields");
  await by("Approve review").click();
  await expect(ledger).toContainText("1 / 2");
  const west=ticks+3;
  await expect(ledger).toContainText(west+" → "+(west+1));
  const partial=await download();
  expect(partial).toMatchObject({now:ticks+1,policy:"responsive",completed:[{issued:0,arrived:{"east.moved":ticks}}]});
  expect(partial.digest).toMatch(/^fag_[a-f0-9]{64}$/);
  await capture("next");
  await by("Simulate team").click();
  await expect(ledger.locator(".th-record")).toHaveCount(2);
  await by("Inspect review 2").click();
  await by("Fill example").click();
  await expect(field("Review tick")).toHaveValue("8");
  await expect(field("Handoff reading")).toHaveValue("56");
  await field("Measured reading").fill("4");
  if(miss)await field("Handoff reading").fill("57");
  if(reject){
    await by("Reject review").click();
    await expect(by("Confirm rejection")).toBeDisabled();
    await field("Reason").fill("The final record needs another check.");
  }
  await capture("decision",".th-fields");
  await by(reject?"Confirm rejection":"Approve review").click();
  let result;
  if(reject||miss){
    await expect(ledger).toContainText(/failed/i);
    await expect(by("Export reviewed history")).toHaveCount(0);
    await expect(ledger).toContainText("1 / 2");
  }else {
    await expect(ledger).toContainText("2 / 2");
    result=await download();
    expect(result.digest).toBe(partial.digest);
    expect(result.completed).toHaveLength(2);
    expect(result.completed[1]).toMatchObject({issued:west,arrived:{"west.moved":west+1},checked:8});
    expect(result.now).toBe(8);
  }
  await capture("end");
  expect(partial.format).toBe("fabric1.reviewed-handoff.v1");
  expect(partial).not.toHaveProperty("handoff");
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=transfer&view=transition&panel=handoff",
    {waitUntil:"domcontentloaded",timeout:70000});
  const replay=page.getByRole("region",{name:"History check"});
  const place=async(data:unknown)=>{
    await replay.getByLabel("Reviewed history file").setInputFiles({
      name:"record.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))
    });
  };
  await expect(replay).toBeVisible();
  await place(partial);
  await expect(replay).toContainText("Next launch at tick "+west);
  await shot("handoff-replay",'[aria-label="History check"]');
  await place({...partial,format:undefined});
  await expect(replay).toContainText("Choose a reviewed project history");
  await place({...partial,digest:"fag_"+"0".repeat(64)});
  await expect(replay).toContainText("another timing study");
  if(result){
    expect(result.handoff).toEqual({value:56,unit:"kwh"});
    await place({...result,handoff:{value:55,unit:"kwh"}});
    await expect(replay).toContainText("misses its required interval");
    await expect(button("View matching timeline")).toHaveCount(0);
    await place(result);
    await expect(replay).toContainText("Reported 56 kWh · Modeled 56 kWh");
    await shot("handoff-matched",'[aria-label="History check"]');
    await button("View matching timeline").click();
    await expect(page.locator(".arrival-plot")).toBeVisible();
    await expect(page.locator(".arrival-line:not(.arrival-label)>span")).toHaveText([
      String(ticks),"0 → "+ticks,"0 → "+ticks,"1",west+" → "+(west+1),west+" → "+(west+1)]);
  }
  expect(errors).toEqual([]);
  if(miss||reject){
    await page.getByRole("link",{name:"Campus handoff",exact:true}).click();
    await expect(region).toContainText("9 tasks · 3 reviews");
    await expect(region).toContainText("6.5 kWh");
    await expect(region).toContainText("64");
    await shot("campus-source",'[aria-label="Handoff project"]');
    await button("Save source").click();
    await button("Draft handoff system").click();
    await expect(ledger.locator("button.th-row")).toHaveCount(9);
    await capture("campus");
    for(const action of ["Run evaluation","Publish this version","Confirm publication"])await by(action).click();
    const sample=miss?{"east.demand":2,"west.supply":2}:{"west.demand":2,"west.supply":2};
    await page.getByLabel(/^Project input/).fill(JSON.stringify(sample));
    await by("Start project").click();
    await expect(ledger).toContainText("0 / 3");
    for(let i=1;i<=3;i++){
      await by("Simulate team").click();
      await expect(ledger.locator(".th-record")).toHaveCount(i*2);
      await by("Inspect review "+i).click();
      await by("Fill example").click();
      await expect(field("Review tick")).toHaveValue(String(i===3?8:i*2+(miss?1:0)));
      await field("Measured reading").fill(miss?"7.5":"8");
      if(i===3)await field("Handoff reading").fill("12");
      await by("Approve review").click();
      await expect(ledger).toContainText(i+" / 3");
      await capture("campus-"+i);
    }
    const joint=await download();
    expect(joint.digest).toBe("fag_210299c0ab8705a1c31bc0acf11b8f83ba35aedab3b4e5fafb2d11c23b35fa75");
    expect(joint.completed.map((r:{issued:number})=>r.issued)).toEqual(miss?[0,3,5]:[0,2,4]);
    expect(joint.completed.every((r:{receipts:unknown[]})=>r.receipts.length===3)).toBeTruthy();
  }
  expect(errors).toEqual([]);
  if(dir)await writeFile(dir+"/handoff-"+width+".json",JSON.stringify({logs,bars,partial,result}));
});
