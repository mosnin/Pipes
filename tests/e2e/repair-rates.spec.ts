import {readFile,writeFile} from "node:fs/promises";
import {test,expect,type Locator} from "@playwright/test";

test.describe.configure({mode:"parallel"});

for(const width of [1440,390,1024,320])test("fits operational clocks, challenges a later interval and inspects private history at "+width,async({page})=>{
  test.setTimeout(180000);
  page.setDefaultTimeout(25000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=inference&view=reliability&panel=repairs&report=rates",
    {waitUntil:"domcontentloaded",timeout:85000});
  const root=page.locator(".fcr");
  const button=(name:string,within=root)=>within.getByRole("button",{name,exact:true});
  const go=(s:string)=>button(s).click();
  const shot=async (label:string,part?:Locator)=>{
    if(part)await part.evaluate(n=>n.scrollIntoView({block:"center"}));
    else await page.locator(".rf-reliability").evaluate(n=>n.scrollTop=0);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS+"/rates-"+width+"-"+label+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await root.locator(".fcr-top,.fcr-summary,.fcr-table,.fcr-line,.fcr-split,.fcr-test,.fcr-detail,.fcr-export,.fcr-history,.fcr-id,.fcr-spans")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(errors).toEqual([]);
  };
  const read=(sel:string)=>root.locator(sel).evaluateAll(ns=>ns.map(n=>n.textContent?.trim()));
  const download=async(name:string)=>{
    const done=page.waitForEvent("download");
    await go(name);
    return JSON.parse(await readFile(await (await done).path(),"utf8"));
  };
  const load=async(value:object)=>{
    await root.locator('input[type="file"]').setInputFiles({name:"data.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  };
  const summary=()=>read(".fcr-summary strong"),context=root.locator(".fcr-context");
  const mode=(name:string)=>root.getByRole("navigation",{name:"Measurement views"})
    .getByRole("button",{name,exact:true}).click();
  const select=async(label:string,choice:string)=>{
    await root.locator('[data-slot=select-trigger][aria-label="'+label+'"]').click();
    await page.locator('[role=menu]').getByText(choice,{exact:true}).click();
  };
  const table=()=>root.locator("[data-clock]").evaluateAll(rows=>rows.map(node=>{
    const band=node.querySelector(".fcr-band")!;
    const bound=band.querySelector("line[data-interval]")!;
    return {labels:Array.from(node.children,n=>n.textContent?.trim()),high:band.querySelector("svg")!.getAttribute("data-scale"),
      from:bound.getAttribute("x1"),to:bound.getAttribute("x2"),
      baseline:band.querySelector("i")!.style.left,rate:band.querySelector("b")!.style.left};
  }));
  const details=()=>read(".fcr-detail dd");
  const scores=()=>root.locator("[data-check]").evaluateAll(rows=>rows.map(n=>Array.from(n.children,cell=>
    cell.querySelector("em")?[cell.firstChild?.textContent,cell.querySelector("em")!.textContent]:cell.textContent)));
  const bins=()=>root.locator("[data-bin]").evaluateAll(rows=>rows.map(n=>Array.from(n.children,c=>c.getAttribute("height"))));
  const spans=()=>read(".fcr-spans dd");
  const history=root.getByRole("slider",{name:"Observation window"});
  await expect(context).toContainText("Stable example",{timeout:51000});
  const observed=await summary();
  expect(observed).toEqual(["99.83%","5 of 12","815 failures","Draft fits better"]);
  const info=await read(".fcr-summary small");
  const failures=await table();
  await shot("start");
  await shot("table",root.locator(".fcr-table"));
  await go("Inspect West power");
  await mode("Repairs");
  const repairs=await table();
  const selected=await details();
  expect(selected).toEqual(expect.arrayContaining(["114","345.46","0.33/h"]));
  await shot("detail",root.locator(".fcr-detail"));
  await go("99%");
  await expect(root.locator(".fcr-cols")).toContainText("99%");
  const wider=await details();
  expect(wider[5]).not.toEqual(selected[5]);
  await go("95%");
  await expect(root.locator(".fcr-cols")).toContainText("95%");
  await mode("Later period");
  const later=await scores();
  await shot("validation",root.locator(".fcr-test"));
  await mode("History");
  const exposure=await bins();
  await expect(history).toHaveAttribute("aria-valuetext","Day 60");
  const sixty=await spans();
  await go("Find first gap");
  await expect(history).toHaveAttribute("aria-valuetext","Day 20");
  const gap=await spans();
  expect(gap[3]).toBe("24.00 h");
  await shot("gap",root.locator(".fcr-history"));
  await select("History","east.beta.timeout");
  const single=await bins(),missing=await spans();
  expect(missing).toEqual(["0.00 h","0.00 h","0.00 h","24.00 h","0","0"]);
  await history.fill("64");
  await expect(history).toHaveAttribute("aria-valuetext","Day 65");
  await mode("Files");
  const raw=await download("Save example log");
  const totals=await download("Export totals");
  const draft=await download("Save draft");
  expect(raw.changes.length).toBe(3063);
  expect(totals).toMatchObject({basis:"synthetic",changes:3063,peak:1,external_action_authorized:false});
  expect(JSON.stringify(totals).length).toBeLessThan(1050);
  expect(totals.initial).toBeUndefined();
  expect(draft.groups[3].repairPerHour).toBeCloseTo(.329992172,8);
  await shot("files",root.locator(".fcr-id"));
  await go("Changed example");
  await expect(context).toContainText("Changed example");
  await expect(root).toContainText("Original fits better");
  const changed=await summary();
  expect(await table()).toEqual(failures);
  await mode("Later period");
  const validation=await scores();
  await mode("Files");
  expect(await download("Save draft")).toEqual(draft);
  const laterTotals=await download("Export totals");
  expect(laterTotals.fit).toEqual(totals.fit);
  expect(laterTotals.test).not.toEqual(totals.test);
  await load(totals);
  await expect(context).toContainText("Imported totals");
  expect(await summary()).toEqual(observed);
  await mode("History");
  await expect(root).toContainText("Totals contain no event times");
  await load({...totals,basis:"observed"});
  await expect(root.getByRole("alert")).toContainText("totals have changed");
  await expect(context).toContainText("Imported totals");
  expect(await summary()).toEqual(observed);
  await load({...raw,changes:[[2,2,"R"],[3,3,"R"]]});
  await expect(root.getByRole("alert")).toContainText("exceed the observed crews");
  expect(await summary()).toEqual(observed);
  const template=await download("Log template");
  expect(template.initial).toBe("??????????");
  await load(template);
  await expect(context).toContainText("Imported log");
  await expect(root).toContainText("No rate changes");
  await expect(button("Try draft in study")).toBeDisabled();
  await load(raw);
  await expect(root).toContainText("Draft fits better");
  await go("Try draft in study");
  await expect(page.locator(".frr-board [data-fact=minutes]")).toHaveText("17.70 min");
  expect(errors).toEqual([]);
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/rates-"+width+".json",
    JSON.stringify({observed,info,failures,repairs,selected,wider,later,exposure,sixty,gap,single,missing,totals,draft,
      changed,validation,laterTotals}));
});
