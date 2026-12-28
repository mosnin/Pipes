import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Locator } from "@playwright/test";

test.describe.configure({mode:"parallel"});

for (const width of [1440,390,1024,320]) test("replays uncertain completions and rehearses an observation-based decision at "+width, async ({page}) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(25000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width>=1000?960:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=transfer&view=transition",{waitUntil:"domcontentloaded",timeout:85000});
  const root=page.locator(".arrival-board");
  const button=(name:string,within=root)=>within.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name,root.getByRole("navigation",{name:"Timing views"})).click();
  const ready=()=>expect(root).toHaveAttribute("aria-busy","false");
  const shot=async(name:string,place?:Locator)=>{
    if(place)await place.evaluate(n=>n.scrollIntoView({block:"center"}));
    else await root.evaluate(n=>n.scrollTop=0);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)
      await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/arrival-"+width+"-"+name+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await root.locator(".cc-controls,.arrival-head,.arrival-range,.arrival-line,.arrival-policies,.arrival-legend,.arrival-plot,.arrival-cell,.arrival-matrix,.arrival-branch,.cc-notes,.cc-flex,.arrival-chart,.arrival-policy")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(errors).toEqual([]);
  };
  const download=async(name:string)=>{
    const done=page.waitForEvent("download");
    await button(name).click();
    return JSON.parse(await readFile(await (await done).path(),"utf8"));
  };
  const file=async(name:string,value:object)=>{
    await root.getByLabel(name).setInputFiles({name:"review.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  };
  const read=(sel:string)=>root.locator(sel).evaluateAll(ns=>ns.map(n=>n.textContent?.trim()));
  const select=async(name:string,value:string)=>{
    await button(name).click();
    await page.getByRole("menuitemradio",{name:value,exact:true}).click();
  };

  const header=root.locator(".arrival-head"),plot=root.locator(".arrival-plot");
  await expect(header).toContainText("A responsive timetable passes");
  await ready();
  await expect(plot).toBeVisible();
  const slider=root.getByLabel("Trace time");
  const series=()=>plot.locator("polyline").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("points")));
  const exact=async()=>{
    await slider.press("End");
    await plot.locator("summary").click();
    const result=await read(".arrival-plot dd");
    await plot.locator("summary").click();
    return result;
  };
  await shot("timeline");
  const head=await read(".arrival-head .cc-caption>*"),lines=await read(".arrival-line:not(.arrival-label)>span");
  const policies=await read(".arrival-policy strong,.arrival-policy small,.handoff-panel dd");
  expect(lines).toEqual(["3","0 → 3","0 → 3","1","4 → 5","6 → 7"]);
  const reserve=await series(),limits=await exact();
  expect(limits).toEqual(["-4","4","-4","4"]);
  await slider.press("Home");
  const samples=[];
  for(let i=0;i<17;i++){
    samples.push([await slider.getAttribute("aria-valuetext"),...await read(".arrival-legend strong")]);
    if(i<16)await slider.press("ArrowRight");
  }
  await button("View final target").click();
  const stored=await series(),end=await exact();
  expect(end).toEqual(["64","56","64","56"]);
  await shot("target",plot);
  await button("View measurement").click();
  const packet=await download("Export study");
  await go("Cases");
  const grid=root.locator(".arrival-matrix");
  await expect(grid.locator(".arrival-cell")).toHaveCount(9);
  const results=await read(".arrival-cell strong,.arrival-cell span"),bad=await read(".handoff-panel dd");
  const labels=await grid.locator(".arrival-cell").evaluateAll(ns=>ns.map(n=>n.getAttribute("aria-label")));
  await shot("matrix",grid);
  await button("Calendar 2, durations 2, Pass, responsive").click();
  const safe=await read(".handoff-panel dd");
  await button("Open timeline").click();
  await expect(plot).toBeVisible();
  expect(await exact()).toEqual(["4","4","4","4"]);
  await button("Inspect decisions").click();
  const response=await read("button.arrival-branch>*");
  await button("Inspect decision 3").click();
  await select("Observed duration for east.moved","3 ticks");
  await button("Report round").click();
  const drill=root.locator(".arrival-drill");
  await expect(drill).toContainText("Start round 2 at tick 6");
  const due=await read(".arrival-drill dd,.arrival-drill strong");
  await shot("decision",drill);
  await button("Miss dispatch").click();
  await expect(drill).toContainText("planned dispatch tick has passed");
  await expect(button("Report round")).toHaveCount(0);
  await button("Restart").click();
  await button("Report round").click();
  await button("Report round").click();
  await expect(drill).toContainText("Every round reviewed");
  const done=await download("Save simulated history");
  expect(done.digest).toEqual(packet.digest);
  expect(done.completed.map((r:{issued:number})=>r.issued)).toEqual([0,4]);
  await button("Open this timeline").click();
  await expect(plot).toBeVisible();
  expect(await exact()).toEqual(["4","4","4","4"]);
  await go("Windows");
  const clock=await download("Save windows");
  const quote=await read(".handoff-panel dd");
  await shot("windows");
  await root.getByLabel("Earliest round 1",{exact:true}).fill("3");
  await expect(button("Check windows")).toBeDisabled();
  await button("Vary both jobs").click();
  await button("Check windows").click();
  await expect(header).toContainText("Only hindsight passes");
  const future=await read(".arrival-head .cc-caption>*");
  await go("Cases");
  await expect(grid.locator(".arrival-cell")).toHaveCount(20);
  await shot("more",grid);
  await button("Next columns").click();
  await expect(grid.locator(".arrival-cell")).toHaveCount(4);
  await go("Decisions");
  const counter=await read("button.arrival-branch>*");
  await select("Timing rule","Hindsight only");
  await expect(button("Report round")).toHaveCount(0);
  const hindsight=await read("button.arrival-branch>*");
  await shot("hindsight");
  await go("Windows");
  await button("Remove final target").click();
  await button("Check windows").click();
  await expect(header).toContainText("A fixed timetable passes");
  const fixed=await read(".arrival-head .cc-caption>*");
  await file("Window request",clock);
  await expect(root).toContainText("Loaded the windows");
  await file("Timing study",packet);
  await expect(root).toContainText("matches every field");
  await file("Timing study",{...packet,digest:packet.digest+"1"});
  await expect(root).toContainText("saved study differs");
  await button("Rounds").click();
  await page.locator(".handoff-board").getByRole("button",{name:"Dispatch windows",exact:true}).click();
  await expect(header).toContainText("A responsive timetable passes");
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/arrival-"+width+".json",
    JSON.stringify({head,lines,policies,reserve,limits,samples,stored,end,results,labels,bad,safe,response,due,
      quote,future,counter,hindsight,fixed,digest:packet.digest}));
  expect(errors).toEqual([]);
});
