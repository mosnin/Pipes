import {expect,test} from "@playwright/test";
import {readFileSync} from "node:fs";

for(const width of [1440,390,320,1280])test("rehearses a causal response, enforces the agreement and releases four orders at "+width,async({page})=>{
  test.setTimeout(155000);
  const errors:string[]=[];
  page.setDefaultTimeout(18000);
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  page.on("pageerror",e=>errors.push(e.message));
  await page.setViewportSize({width,height:width>1000?1030:844});
  await page.addInitScript(w=>localStorage.setItem("theme",w===1280?"light":"dark"),width);
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/systems?network=plants&view=pool&policy=coordinated",{timeout:70000});
  const by=(name:string)=>page.getByRole("button",{name,exact:true});
  const pool=page.getByRole("region",{name:"Coordination comparison"});
  const group=page.getByRole("region",{name:"Coordinated group"});
  const save=by("Draft coordinated system");
  async function capture(stage:string,selector=".wv-grid"){
    await page.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(resolve));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/coord-"+stage+"-"+width+".png",animations:"disabled"});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const excess=await page.locator(".wv-grid,.pl-work,.pl-facts,.pl-tools,.wv-proof li,.wv-choices,.wv-timing,.wv-heading").evaluateAll(
      rows=>rows.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    expect(excess).toEqual([]);
  }
  async function download(name:string){
    const [d]=await Promise.all([page.waitForEvent("download"),by(name).click()]);
    return JSON.parse(readFileSync(await d.path(),"utf8"));
  }
  async function limit(n:number){
    await by("Edit demand").click();
    await page.getByLabel("Pool limit",{exact:true}).fill(String(n));
    await by("Compare calendars").first().click();
  }
  await expect(pool).toContainText("1,280 joint orders",{timeout:55000});
  await expect(pool).toContainText("Independent864");
  await expect(by("Choose A")).toBeDisabled();
  await expect(by("Choose A")).toContainText("2 over limit");
  await capture("current");
  await by("Prior requests").click();
  await expect(pool).toContainText("1,152 joint orders");
  await expect(by("Choose A")).toContainText("Future overload");
  await pool.getByText("Why A is held",{exact:true}).click();
  await expect(pool.locator(".wv-proof li")).toHaveCount(2);
  await expect(pool.locator(".wv-proof li").last()).toContainText("16 / 14");
  await capture("prior",".wv-proof");
  await limit(10);
  await expect(pool).toContainText("No policy covers every outside request.");
  await expect(save).toHaveCount(0);
  await capture("blocked",".wv-proof");
  await limit(14);
  await by("Current requests").click();
  await by("A and B").click();
  await expect(by("Choose A")).toBeEnabled();
  await by("Choose B").click();
  await by("Choose A").click();
  const example=await download("Export trace");
  expect(example).toMatchObject({format:"fabric1.rehearsal.v1",timing:"current",capacity:14,orders:"1280"});
  expect(example.rows).toHaveLength(16);
  expect(example.rows[5]).toMatchObject({turn:2,cell:1,used:10,lane:0});
  await capture("mixed");
  await save.click();
  await expect(group).toContainText("1,280 joint orders");
  const record=await download("Export agreement");
  expect(record).toMatchObject({format:"fabric1.coordination.v1",agreement:{timing:"current"},summary:{peak:14,orders:"1280",waves:12,load:[8,14,12,12,8]}});
  expect(record.waves).toHaveLength(16);
  expect(record).not.toHaveProperty("lanes");
  for(const action of ["Run evaluation","Publish this version","Confirm publication","Start project"])await by(action).click();
  await expect(group).toContainText("0 / 16");
  await expect(group).toContainText("Joint orders left1,280");
  await capture("empty");
  await by("Simulate team").click();
  await expect(group).toContainText("16 / 16");
  const live=await download("Export reports");
  expect(live).toMatchObject({version:record.version,observed:{reported:16,remaining:"1"}});
  expect(Object.keys(live.lanes)).toHaveLength(16);
  await capture("live");
  await by("Inspect sequence").click();
  const sequences=page.getByRole("group",{name:"Turn sequences"});
  for(const [k,text] of ["ABBA","ABBB","BABA","BABB"].entries()){
    await expect(sequences.getByRole("button").nth(k)).toContainText(text);
    await sequences.getByRole("button").nth(k).click();
    await page.getByLabel("Decision notes",{exact:true}).fill("Checked press "+(k+1));
    await by("Approve").click();
    await expect(sequences.getByRole("button").nth(k)).toContainText("Released");
  }
  await expect(page.locator(".tr-output")).toHaveCount(4);
  await page.getByLabel("Decision notes",{exact:true}).fill("Reviewed both plants.");
  await by("Approve").click();
  await expect(page.getByText("25 / 25",{exact:true})).toBeVisible();
  await by("Coordination").click();
  await expect(group).toContainText("Joint orders left1");
  expect(errors).toEqual([]);
});