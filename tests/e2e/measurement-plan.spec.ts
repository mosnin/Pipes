import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("isolates an overload with a minimum panel, checks a common endpoint and follows an observation at "+width,async({page})=>{
  test.setTimeout(360000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const root=page.locator(".st-scroll.rg");
  const score=root.locator(".rg-score:visible");
  const panel=root.locator(".rgm:visible");
  const by=(name:string)=>panel.getByRole("button",{name,exact:true});
  const top=(name:string)=>root.getByRole("button",{name,exact:true});
  const ready=()=>expect(root).toHaveAttribute("aria-busy","false",{timeout:80000});
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  async function shot(id:string,target?:string){
    await ready();
    await page.mouse.move(0,0);
    if(target)await root.locator(target).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>{el.scrollTop=0;});
    const data=await root.evaluate(el=>{
      const nodes=(s:string)=>[...el.querySelectorAll<HTMLElement>(s)].filter(v=>v.getClientRects().length);
      const cells=(s:string)=>nodes(s).map(x=>x.innerText.trim());
      return {score:cells(".rg-score b"),summary:cells(".rgm-summary"),facts:cells(".rgm .rg-focus"),
        choices:cells(".rgm-selected .rgm-row"),outcomes:cells(".rgm-counts .pg-line b"),
        common:nodes(".rgm-common tbody tr").map(t=>[...t.children].map(v=>v.textContent)),
        loads:nodes(".rgm-map tbody tr").map(t=>[...t.querySelectorAll("button")].map(b=>[b.dataset.count,b.textContent])),
        replay:cells(".rg-witness .rg-focus .pg-line"),notice:cells("[role=alert]"),
        width:[el.scrollWidth,el.clientWidth,document.documentElement.scrollWidth]};
    });
    expect(data.width[0]).toBeLessThanOrEqual(data.width[1]+1);
    expect(data.width[2]).toBeLessThanOrEqual(width+1);
    expect(data.notice).toEqual([]);
    evidence[id]=data;
    if(caps)await page.screenshot({path:caps+"/sensors-"+width+"-"+id+".png",animations:"disabled"});
  }
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=region&view=scale&panel=diagnosis",{timeout:90000});
  await expect(score).toContainText("4,738,381,338,321,616,896",{timeout:80000});
  await expect(by("Trace regional shortage")).toBeVisible();
  await shot("setup");
  await by("Trace regional shortage").click();
  await expect(panel).toContainText("Indistinguishable starts",{timeout:80000});
  await expect(panel.locator(".rgm-common tbody tr")).toHaveCount(48);
  await shot("initial");
  await by("Replay pass").click();
  const check=root.locator(".rg-witness .rg-focus:visible");
  await expect(check).toContainText("#3790705070657293516",{timeout:70000});
  await expect(check).toContainText("Within limits");
  await shot("pass",".rg-witness");
  await by("Test ±2.5 kW").click();
  await expect(panel.locator(".rgm-common tbody tr")).toHaveCount(72,{timeout:80000});
  await expect(panel.locator(".rgm-common tbody tr").first()).toContainText("11.5");
  await shot("touch",".rgm .rg-focus");
  async function lean(key:string,theorem:string){
    const [download]=await Promise.all([page.waitForEvent("download"),by("Panel proof").click()]);
    expect((await readFile(await download.path(),"utf8"))).toContain(theorem);
    if(caps)await download.saveAs(caps+"/sensors-"+width+"-"+key+".lean");
  }
  await lean("touch","theorem blind");
  await by("Test ±2 kW").click();
  await expect(panel).toContainText("Minimum cost · 12",{timeout:80000});
  await expect(panel.locator(".rgm-selected .rgm-row")).toHaveCount(4);
  await shot("minimum");
  await lean("minimum","theorem optimal");
  await by("Replay pass without zone1.site1.alpha.east.load trial").click();
  await expect(check).toContainText("Within limits",{timeout:80000});
  await shot("necessity",".rg-witness");
  const replayIds=await root.locator(".rg-outcome .rg-item button").evaluateAll(nodes=>nodes.map(el=>{
    const digits=document.createRange();
    digits.selectNodeContents(el);
    return {id:el.textContent,lines:new Set(Array.from(digits.getClientRects(),r=>Math.round(r.top))).size,fits:el.scrollWidth<=el.clientWidth+1};
  }));
  expect(replayIds).toContainEqual({id:"#4738381338321616895",lines:1,fits:true});
  expect(replayIds.every(r=>r.lines===1&&r.fits)).toBe(true);
  const [file]=await Promise.all([page.waitForEvent("download"),top("Export capacity study").click()]);
  const raw=await readFile(await file.path());
  const data=JSON.parse(raw.toString());
  expect(data.report.trace.panel.selected[0].without).toBe(await root.getByLabel("Combination ID",{exact:true}).inputValue());
  if(caps)await writeFile(caps+"/sensors-"+width+".study.json",raw);
  await root.locator("input[type=file]").setInputFiles({name:"saved.json",mimeType:"application/json",buffer:raw});
  await expect(root.locator(".pg-preview")).toBeVisible({timeout:80000});
  await expect(panel).toContainText("Minimum cost · 12");
  await expect(by("Edit plan")).toHaveCount(0);
  await shot("opened");
  await top("Discard preview").click();
  await by("Load map").click();
  await by("zone1.site1.alpha · Load 5 · 100%").click();
  await expect(panel.locator(".rgm-counts").first()).toContainText("274,624");
  await shot("targets",".rgm");
  await by("Passing").click();
  await shot("passing",".rgm-map");
  await by("Readings").click();
  await expect(panel).toContainText("9,062,624 / 17,850,625");
  await shot("low",".rgm");
  await by("35 kW").click();
  await shot("high",".rgm");
  await by("Apply reading").click();
  await expect(score.locator("b").nth(2)).toHaveText("9,062,624",{timeout:80000});
  await expect(panel.locator(".rgm-common tbody tr")).toHaveCount(47);
  await shot("filtered");
  if(caps)await writeFile(caps+"/sensors-"+width+".json",JSON.stringify(evidence));
  expect(errors).toEqual([]);
});

for(const width of [1280,390])test("edits a trial probe, rejects an out-of-range ID and removes the trial at "+width,async({page})=>{
  test.setTimeout(240000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.setViewportSize({width,height:width===390?844:960});
  const root=page.locator(".st-scroll.rg");
  const panel=root.locator(".rgm:visible");
  const by=(name:string)=>panel.getByRole("button",{name,exact:true});
  const field=(name:string)=>panel.getByLabel(name,{exact:true});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=region&view=scale",{timeout:90000});
  await expect(root.locator(".rg-score")).toBeVisible({timeout:80000});
  await root.getByRole("button",{name:"Diagnosis",exact:true}).click();
  await by("Trace regional shortage").click();
  await expect(panel).toContainText("Indistinguishable starts",{timeout:80000});
  await by("Edit plan").click();
  await field("Target ID").fill("4738381338321616896");
  await expect(by("Find measurements")).toBeDisabled();
  await field("Target ID").fill("4738381338321616895");
  await by("Add trial").click();
  await expect(by("Find measurements")).toBeDisabled();
  await field("Error ± kW").fill("2");
  await field("Cost per copy").fill("-1");
  await expect(by("Include trial")).toBeDisabled();
  await field("Cost per copy").fill("4");
  const caps=process.env.FABRIC1_SCREENSHOTS;
  if(caps){
    await panel.evaluate(el=>el.scrollIntoView({block:"start"}));
    await page.screenshot({path:caps+"/sensors-"+width+"-edit.png",animations:"disabled"});
  }
  await by("Include trial").click();
  await by("Add trial").click();
  await expect(by("Include trial")).toBeDisabled();
  await by("Cancel trial").click();
  await by("Find measurements").click();
  await expect(panel).toContainText("Minimum cost · 16",{timeout:80000});
  await by("Edit plan").click();
  await by("Remove trial 1").click();
  await by("Find measurements").click();
  await expect(panel).toContainText("Indistinguishable starts",{timeout:80000});
  await expect(panel.locator(".rgm-common tbody tr")).toHaveCount(48);
  expect(errors).toEqual([]);
});
