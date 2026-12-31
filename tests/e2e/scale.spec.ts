import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("counts a regional system, replays a shortage and compares discrete upgrades at "+width,async({page})=>{
  test.setTimeout(310000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const demo=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=region&view=scale";
  const root=page.locator(".st-scroll.rg");
  const by=(name:string)=>root.getByRole("button",{name,exact:true});
  const field=(name:string)=>root.getByLabel(name,{exact:true});
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const shot=async(id:string,selector?:string)=>{
    await expect(root).toHaveAttribute("aria-busy","false");
    await page.mouse.move(0,1);
    if(selector)await root.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>{el.scrollTop=0;});
    const data=await root.evaluate(el=>{
      const nodes=(s:string)=>[...el.querySelectorAll<HTMLElement>(s)].filter(v=>v.getClientRects().length);
      const content=(s:string)=>nodes(s).map(x=>x.innerText);
      return {width:document.body.scrollWidth,root:el.scrollWidth-el.clientWidth,
        excess:nodes(".rg-columns,.rg-score,.rg-score b,.rg-tree,.rg-node,.rg-resource,.rg-witness,.rg-signal,.rg-bucket,.rg-price,.rg-method,.rg-edit,.rg-item,.rg-chart").filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className),
        summary:content(".rg-score b"),headers:content(".rg-status"),tree:content("button.rg-node"),
        counts:content(".rg-item"),buckets:content("button.rg-bucket"),costs:content("[data-total].rg-price"),
        circles:nodes(".rg-chart circle").map(x=>[x.getAttribute("aria-label"),x.dataset.grade,x.getAttribute("cx"),x.getAttribute("cy")]),
        pools:content(".rg-resource"),replay:content(".rg-witness .rg-focus"),issues:content("[role=alert]")};
    });
    evidence[id]=data;
    if(caps)await page.screenshot({path:caps+"/scale-"+width+"-"+id+".png",animations:"disabled"});
    expect.soft(data.width,id).toBeLessThanOrEqual(width+1);
    expect.soft(data.root,id).toBeLessThanOrEqual(2);
    expect.soft(data.excess,id).toEqual([]);
  };
  const status=root.locator(".rg-score:visible");
  const target=root.locator(".rg-witness .rg-focus:visible");
  const ready=async()=>expect(root).toHaveAttribute("aria-busy","false",{timeout:60000});
  const save=async()=>{
    const [f]=await Promise.all([page.waitForEvent("download"),by("Export capacity study").click()]);
    return readFile(await f.path());
  };
  const open=async(buffer:Buffer)=>{
    await root.locator("input[type=file]").setInputFiles({name:"capacity.json",mimeType:"application/json",buffer});
  };
  await page.goto(demo);
  await expect(status).toContainText("4,738,381,338,321,616,896",{timeout:75000});
  await expect(status).toContainText("245,525,892,257,859,057");
  await expect(status).toContainText("46.2%");
  await shot("region");
  if(width<500){
    await by("Edit conditions").click();
    await expect(by("Compare limits")).toBeInViewport();
    await root.evaluate(el=>{el.scrollTop=0;});
  }
  await by("Expand all").click();
  await by("Inspect zone1.site1").click();
  await expect(root.locator(".rg-tree .rg-focus")).toContainText("30 of 36");
  await shot("sites",".rg-tree");
  await by("Replay Over capacity #1334").click();
  await expect(target).toContainText("Resource shortage · reserve",{timeout:45000});
  await shot("short",".rg-witness");
  await field("Combination ID").fill("4738381338321616896");
  await expect(by("Replay case")).toBeDisabled();
  await field("Combination ID").fill("4738381338321616895");
  await by("Replay case").click();
  await expect(target).toContainText("Resource shortage · grid",{timeout:45000});
  await shot("last",".rg-witness");
  await by("Demand").click();
  await expect(root.locator(".rg-chart circle")).toHaveCount(145);
  await root.locator(".rg-chart circle").first().press("ArrowRight");
  await expect(by("Demand total 2")).toHaveAttribute("aria-pressed","true");
  await shot("demand",".rg-demand");
  await by("Replay #5").click();
  await expect(target).toContainText("Combination #5",{timeout:45000});
  await expect(field("Combination ID")).toHaveValue("5");
  await shot("chosen",".rg-witness");
  await by("Next totals").click();
  await expect(by("Demand total 9")).toHaveAttribute("aria-pressed","true");
  await field("Filter totals").click();
  await page.getByText("Over",{exact:true}).last().click();
  await shot("excess",".rg-demand");
  await by("Method").click();
  await expect(root.locator(".rg-method")).toContainText("Pion WebAssembly");
  await shot("method",".rg-method");
  const before=await save();
  await field("Regional grid").fill("1493");
  await by("Compare limits").click();
  await expect(status).toContainText("258,406,160,130,263,187",{timeout:45000});
  await shot("grid");
  await field("Regional grid").fill("1488");
  await field("Mobile reserve").fill("383");
  await by("Compare limits").click();
  await expect(status).toContainText("317,814,778,457,021,745",{timeout:45000});
  await shot("reserve");
  await by("Budget").click();
  await field("Available budget").fill("20");
  await field("Regional grid price").fill("0");
  await expect(by("Allocate budget")).toBeDisabled();
  await field("Regional grid price").fill("1");
  await by("Allocate budget").click();
  await expect(status).toContainText("423,447,983,103,861,099",{timeout:45000});
  await expect(root.locator(".rg-costs")).toContainText("best count costs 19 of 20");
  await expect(root.locator(".rg-price[data-total]")).toHaveCount(7);
  await shot("optimum");
  const saved=await save();
  const report=JSON.parse(saved.toString());
  expect(report.report.investment.selected.limits).toEqual([1497,388]);
  if(caps){
    await writeFile(caps+"/scale-"+width+"-before.json",before);
    await writeFile(caps+"/scale-"+width+"-budget.json",saved);
  }
  await by("Review limits").click();
  await expect(root.locator(".rg-proposal")).toContainText("1,488 → 1,497");
  await shot("review",".rg-proposal");
  await by("Apply to draft").click();
  await expect(root.locator(".rg-proposal")).toHaveCount(0);
  await expect(status).toContainText("423,447,983,103,861,099",{timeout:45000});
  await expect(field("Regional grid")).toHaveValue("1497");
  await shot("applied");
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(status).toContainText("245,525,892,257,859,057",{timeout:45000});
  await by("Readings").click();
  await by("Add reading").click();
  const east=field("zone1.site1.alpha.east.load");
  await east.fill("100");
  await by("Filter loads").click();
  await expect(root.locator(".rg-status")).toContainText("No loads match these readings",{timeout:45000});
  await shot("outside");
  await expect(by("Readings")).toHaveAttribute("aria-pressed","true");
  await east.fill("19");
  await by("Filter loads").click();
  // Four listed east loads (14, 24, 14, 14) fall in the closed interval [14, 24].
  await expect(status).toContainText("3,158,920,892,214,411,264",{timeout:45000});
  await expect(status).toContainText("151,880,971,958,625,141");
  await shot("partial");
  report.report.root.fit.count="1";
  await open(Buffer.from(JSON.stringify(report)));
  await expect(root.getByRole("alert")).toContainText("do not match",{timeout:45000});
  await shot("tamper");
  await open(saved);
  await expect(root.locator(".pg-preview")).toContainText("Replayed study",{timeout:45000});
  await expect(by("Review limits")).toHaveCount(0);
  await expect(status).toContainText("423,447,983,103,861,099");
  await shot("replay");
  await by("Discard preview").click();
  await expect(status).toContainText("3,158,920,892,214,411,264");
  await open(before);
  await expect(root.locator(".pg-preview")).toBeVisible({timeout:45000});
  await by("Open model").click();
  await expect(root.locator(".pg-preview")).toHaveCount(0);
  await expect(status).toContainText("245,525,892,257,859,057",{timeout:45000});
  await ready();
  await shot("restored");
  if(caps)await writeFile(caps+"/scale-"+width+"-display.json",JSON.stringify(evidence));
  expect(errors).toEqual([]);
});
