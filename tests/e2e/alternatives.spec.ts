import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("checks which changes work together, prices groups and reopens the search at "+width,async({page})=>{
  test.setTimeout(210000);
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const start=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=research&view=review&case=";
  const root=page.locator(".rv");
  const by=(name:string|RegExp)=>root.getByRole("button",{name,exact:typeof name==="string"});
  const field=(name:string)=>root.getByLabel(name,{exact:true});
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const overview=root.locator(".rv-bars");
  const wait=()=>expect(root).toHaveAttribute("aria-busy","false");
  const shot=async(id:string,sel?:string)=>{
    await page.mouse.move(0,1);
    if(sel)await root.locator(sel).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>{el.scrollTop=0;});
    const data=await root.evaluate(el=>{
      const nodes=(s:string)=>[...el.querySelectorAll<HTMLElement>(s)].filter(v=>v.getClientRects().length);
      const content=(s:string)=>nodes(s).map(x=>x.innerText);
      const excess=nodes(".rv-tabs .st-segments,.rv-cost,.rv-field,.rv-keep,.rv-bits,.rv-breakdown,.rv-lanes,.rv-version,.rv-row,.rv-bar,.rv-dual,.rv-item,.rv-side,.rv-issues,.rv-line,.rv-matrix,.rv-choice,.rv-steps,.rv-ids,.rv-bands,.rv-source").filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.className);
      return {width:document.documentElement.scrollWidth,excess,versions:content(".rv-version code"),
        bits:nodes(".rv-bits").map(node=>[...node.children].map(cell=>cell.getAttribute("data-out"))),
        summaryLine:content(".rv-tools"),selected:content("[data-group]"),tests:content("[data-criterion]"),
        summary:content(".rv-row"),bars:content(".rv-bar strong"),rows:content(".rv-line"),
        matrix:nodes(".rv-matrix [role=row]").map(row=>[...row.querySelectorAll<HTMLElement>("[role=rowheader],[role=cell]")].map(c=>c.innerText)),
        warnings:content(".rv-issues li"),flags:content("[data-flag=true]"),steps:content(".rv-steps code"),
        changes:content(".rv-choice pre"),values:content("pre"),bands:nodes(".rv-bands span").map(x=>[x.getAttribute("title"),x.querySelector("i")?.getAttribute("style")]),
        decision:content(".rv-ids code"),text:(el as HTMLElement).innerText};
    });
    expect(data.width).toBeLessThanOrEqual(width);
    expect(data.excess).toEqual([]);
    evidence[id]=data;
    if(caps)await page.screenshot({path:caps+"/alternatives-"+width+"-"+id+".png",animations:"disabled"});
  };
  await page.goto(start+(width===1024?"teams":"alternatives"),{waitUntil:"domcontentloaded",timeout:85000});
  if(width===1024)await by("Find alternatives").click();
  const all=by("Test 16 combinations");
  await expect(all).toBeEnabled({timeout:55000});
  await page.evaluate(()=>document.fonts.ready);
  await expect(root.locator("[data-edit]")).toHaveCount(6);
  await expect(root.getByRole("checkbox")).toHaveCount(5);
  const jump=page.getByRole("button",{name:"All system views"});
  if(width<800){
    await expect(jump).toBeVisible();
    await jump.click();
    await expect(page.getByRole("menuitem",{name:/Explore nested systems/})).toBeVisible();
    await expect(page.getByRole("menuitem")).toHaveCount(11);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }else await expect(jump).toBeHidden();
  await expect(root.getByRole("navigation",{name:"Version checks"})).toBeVisible();
  await shot("choose",".rv-tools");
  await field("Cost for G2").fill("0");
  await expect(all).toBeDisabled();
  await field("Cost for G2").fill("1");
  await all.click();
  await expect(root).toContainText("Minimum cost 2",{timeout:90000});
  await expect(root).toContainText("4 matches");
  await expect(root.locator("[data-choice]")).toHaveCount(4);
  await expect(root.locator("[data-choice]").first()).toContainText("Withdraw c1, c2");
  await shot("options",".rv-tools");
  await by("Interactions").click();
  await expect(root.locator("[data-choice]")).toHaveCount(4);
  await root.locator('[data-choice="events10"]').click();
  await expect(root.locator('[data-criterion="events"]')).toContainText("example");
  await shot("events",".rv-dual");
  await by("All trials").click();
  await expect(root).toContainText("1–8 of 16 results");
  await expect(root.locator('[data-criterion="signals"]')).toContainText("78 differences");
  await shot("trials",".rv-dual");
  await by("Next results").click();
  await expect(root).toContainText("9–16 of 16 results");
  await root.locator('[data-choice="15"]').click();
  await expect(root.locator('[data-criterion="capacity"]')).toContainText("Pass");
  await expect(by("Try in review")).toHaveCount(0);
  await by("Edit search").click();
  await field("Cost for G1").fill("5");
  await field("Cost for G2").fill("3");
  await field("Group for c5").click();
  await page.getByRole("menuitemradio",{name:"G3",exact:true}).click();
  await expect(by("Test 8 combinations")).toBeEnabled();
  await shot("linked",".rv-tools");
  await by("Test 8 combinations").click();
  await expect(root).toContainText("Minimum cost 1",{timeout:65000});
  await expect(root.locator("[data-choice]").first()).toContainText("Withdraw c4, c5");
  await shot("price",".rv-tools");
  const download=page.waitForEvent("download");
  await by("Export review").click();
  const text=await readFile(await (await download).path(),"utf8");
  const review=JSON.parse(text);
  expect(review.study.reference).toMatch(/^fw_[a-f0-9]{64}$/);
  expect(review.study.menu.groups).toEqual([{edits:["c1"],cost:5},{edits:["c2"],cost:3},{edits:["c4","c5"],cost:1}]);
  await by("Try in review").click();
  await expect(overview).toBeVisible({timeout:45000});
  await wait();
  await expect(root.locator(".rv-bar strong").last()).toHaveText("16 / 16");
  await expect(root).toContainText("2 choices");
  await shot("proposal");
  await by("Save draft").click();
  await expect(by("Save in tab")).toBeDisabled();
  await expect(field("Acknowledge review findings")).not.toBeChecked();
  await field("Open review file").setInputFiles({name:"review.json",mimeType:"application/json",buffer:Buffer.from(text)});
  await expect(root).toContainText("Minimum cost 1",{timeout:65000});
  await by("Edit search").click();
  await by("Lock all").click();
  await by("Test 1 combination").click();
  await expect(root).toContainText("No compatible set");
  await expect(root).toContainText("locked edits alone");
  await shot("locked",".rv-tools");
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/alternatives-"+width+".json",JSON.stringify(evidence));
});
