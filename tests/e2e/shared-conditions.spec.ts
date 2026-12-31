import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("follows a shared load across installed groups, prices one rare shortage and rechecks all loads at "+width,async({page})=>{
  test.setTimeout(320000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const root=page.locator(".st-scroll.rg");
  const score=root.locator(".rg-score:visible");
  const by=(name:string)=>root.getByRole("button",{name,exact:true});
  const field=(name:string)=>root.getByLabel(name,{exact:true});
  const panel=root.locator(".sc:visible");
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
      return {score:cells(".rg-score b"),context:cells(".sc-note"),conditions:cells(".sc-list button"),
        labels:nodes(".sc-matrix tbody tr").map(t=>[...t.children].map(v=>v.textContent)),
        boundary:cells(".sc-trace .pg-line b"),replay:cells(".rg-witness .rg-focus .pg-line"),warning:cells(".sc-shortage b"),
        issues:cells("[role=alert]"),money:cells(".rg-proposal .pg-line span"),
        width:[el.scrollWidth,el.clientWidth,document.documentElement.scrollWidth]};
    });
    expect(data.width[0]).toBeLessThanOrEqual(data.width[1]+1);
    expect(data.width[2]).toBeLessThanOrEqual(width+1);
    evidence[id]=data;
    if(caps)await page.screenshot({path:caps+"/conditions-"+width+"-"+id+".png",animations:"disabled"});
  }
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=region&view=scale",{timeout:90000});
  await expect(score).toContainText("4,738,381,338,321,616,896",{timeout:80000});
  await by("Conditions").click();
  await by("Link shifts and districts").click();
  await expect(score).toContainText("268,435,472",{timeout:60000});
  await expect(score).toContainText(">99.99%");
  await expect(panel.locator(".sc-shortage")).toContainText("1 over capacity");
  await expect(panel.locator(".sc-matrix tbody tr")).toHaveCount(24);
  await shot("conditions");
  await by("Boundaries").click();
  await expect(panel.locator(".sc-trace")).toContainText("268,435,472");
  await shot("boundary",".sc-trace");
  await by("Replay shortage").click();
  const check=root.locator(".rg-witness .rg-focus:visible");
  await expect(check).toContainText("#4738381338321616895",{timeout:45000});
  await expect(check).toContainText("1,512 / 1,488");
  await expect(check.locator("[data-condition]")).toHaveCount(5);
  await shot("over",".rg-witness");
  await by("Labels").click();
  await by("day").click();
  await expect(score.locator("b").first()).toHaveText("16",{timeout:60000});
  await expect(score.locator("b").nth(2)).toHaveText("1");
  await shot("day");
  await by("Open all states").click();
  await expect(score).toContainText("268,435,472",{timeout:60000});
  await by("Budget").click();
  await field("Available budget").fill("24");
  await by("Allocate budget").click();
  await expect(score.locator("b").nth(2)).toHaveText("17,850,626",{timeout:60000});
  await expect(by("Review limits")).toHaveCount(0);
  await expect(by("Recheck all loads")).toBeVisible();
  await shot("price",".rg-proposal");
  await by("Method").click();
  const [proof]=await Promise.all([page.waitForEvent("download"),by("Lean proof").click()]);
  expect((await readFile(await proof.path(),"utf8"))).toContain("theorem step11");
  if(caps)await proof.saveAs(caps+"/conditions-"+width+".lean");
  const [file]=await Promise.all([page.waitForEvent("download"),by("Export capacity study").click()]);
  const raw=await readFile(await file.path());
  const data=JSON.parse(raw.toString());
  expect(data.report.request.drivers).toHaveLength(5);
  expect(data.report.investment.selected).toEqual({limits:[1512,378],cost:24,fit:"17850626"});
  if(caps)await writeFile(caps+"/conditions-"+width+".study.json",raw);
  await root.locator("input[type=file]").setInputFiles({name:"saved.json",mimeType:"application/json",buffer:raw});
  await expect(root.locator(".pg-preview")).toBeVisible({timeout:60000});
  await expect(panel.locator(".sc-list button")).toHaveCount(5);
  await expect(by("Edit condition")).toHaveCount(0);
  await shot("opened");
  await by("Discard preview").click();
  await by("Recheck all loads").click();
  await expect(score.locator("b").first()).toHaveText("4,738,381,338,321,616,896",{timeout:60000});
  await expect(by("Review limits")).toBeVisible();
  await shot("full");
  if(caps)await writeFile(caps+"/conditions-"+width+".json",JSON.stringify(evidence));
  expect(errors).toEqual([]);
});

for(const width of [1280,390])test("authors a shared condition by installation and checks invalid state labels at "+width,async({page})=>{
  test.setTimeout(185000);
  await page.setViewportSize({width,height:width===390?844:960});
  const root=page.locator(".st-scroll.rg");
  const by=(name:string)=>root.getByRole("button",{name,exact:true});
  const field=(name:string)=>root.getByLabel(name,{exact:true});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=region&view=scale",{timeout:85000});
  await expect(root.locator(".rg-score")).toBeVisible({timeout:80000});
  await by("Conditions").click();
  await by("Add condition").click();
  await field("Condition name").fill("batch");
  await field("State for Nominal").fill("first");
  await expect(by("Apply condition")).toBeDisabled();
  const copy=root.getByRole("button",{name:/Copy to selected instances/});
  await copy.click();
  await expect(by("Apply condition")).toBeEnabled();
  const caps=process.env.FABRIC1_SCREENSHOTS;
  if(caps){
    await root.locator(".sc-edit").evaluate(el=>el.scrollIntoView({block:"start"}));
    await page.screenshot({path:caps+"/conditions-"+width+"-edit.png",animations:"disabled"});
  }
  await by("Apply condition").click();
  await expect(root.locator(".rg-score b").first()).toHaveText("6",{timeout:60000});
  await by("Edit condition").click();
  await by("Clear").click();
  await expect(by("Apply condition")).toBeDisabled();
  await field("Include zone1.site1.alpha").check();
  await field("Include zone2.site3.beta").check();
  await by("Apply condition").click();
  await expect(root.locator(".rg-score b").first()).toHaveText((6n**23n).toLocaleString("en-US"),{timeout:60000});
  await by("Remove").click();
  await by("Confirm removal").click();
  await expect(root.locator(".rg-score b").first()).toHaveText("4,738,381,338,321,616,896",{timeout:60000});
});
