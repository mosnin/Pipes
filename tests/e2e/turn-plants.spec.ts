import {expect,test} from "@playwright/test";

for(const width of [1440,390,320])test("coordinates four copies of a tested cell and reviews the joint shift at "+width,async({page})=>{
  const errors:string[]=[];
  test.setTimeout(158000);
  page.setDefaultTimeout(20000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  await page.setViewportSize({width,height:width===1440?1000:844});
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/systems?network=plants",{timeout:75000});
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const ledger=page.getByRole("region",{name:"Turn ledger"});
  const group=page.getByRole("group",{name:"Turn sequences"});
  const panel=page.getByRole("region",{name:"Selected task"});
  async function capture(stage:string,selector:string){
    await page.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(res=>requestAnimationFrame(res));});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const extra=await page.locator(".tr-ledger,.tr-line,.tr-groups,.tr-heading,.tr-summary").evaluateAll(
      rows=>rows.filter(r=>r.clientWidth&&r.scrollWidth>r.clientWidth+2).map(r=>[r.className,r.scrollWidth-r.clientWidth]));
    expect(extra).toEqual([]);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/plants-"+stage+"-"+width+".png",animations:"disabled"});
  }
  await expect(by("Start project")).toBeVisible({timeout:52000});
  await capture("system",".plan-graph");
  await by("Start project").click();
  await expect(panel).toBeVisible();
  await by("Turns").click();
  await expect(group.getByRole("button")).toHaveCount(4);
  await by("Open South plant / Press 2").click();
  await by("Simulate this turn").click();
  await expect(ledger).toContainText("Prefix B");
  await expect(group.getByRole("button").nth(0)).toContainText("····");
  await expect(group.getByRole("button").nth(3)).toContainText("B···");
  await capture("south",".tr-ledger");
  await by("Simulate team").click();
  await expect(group).toContainText("ABBA");
  await expect(group).toContainText("ABBB");
  await capture("all",".tr-ledger");
  for(let i=0;i<4;i++){
    await group.getByRole("button").nth(i).click();
    await expect(panel.locator(".tr-summary")).toContainText("Order ");
    await page.getByLabel("Decision notes",{exact:true}).fill("Checked press "+(i+1));
    await by("Approve").click();
    await expect(group.getByRole("button").nth(i)).toContainText("Released");
  }
  await expect(panel).toContainText("Review four cell orders");
  await expect(panel).toContainText("Upstream results (4)");
  await expect(panel.locator(".tr-output")).toHaveCount(4);
  await expect(panel.locator(".tr-output").nth(0)).toContainText("North plant / Press 1");
  await by("Open South plant / Press 1").click();
  await expect(panel.locator(".tr-summary")).toContainText("Order 5");
  await by("Review four cell orders · review").click();
  await page.getByLabel("Decision notes",{exact:true}).fill("Reviewed both plants.");
  await capture("shift",".cloud-panel");
  await by("Approve").click();
  await expect(by("Approve")).toHaveCount(0);
  await expect(page.getByText("25 / 25",{exact:true})).toBeVisible();
  await capture("closed",".tr-ledger");
});
