import {expect,test} from "@playwright/test";
import {readFileSync} from "node:fs";

for(const width of [1440,390,320,1280])test("hands off a bounded study, rechecks the assignment and retests a draft at "+width,async({page})=>{
  test.setTimeout(260000);
  page.setDefaultTimeout(48000);
  const errors:string[]=[];
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  page.on("pageerror",e=>errors.push(e.message));
  await page.setViewportSize({width,height:width>1000?1030:844});
  await page.addInitScript(w=>localStorage.setItem("theme",w===1280?"light":"dark"),width);
  const base=(process.env.FABRIC1_PREVIEW??"/preview")+"#/evaluations";
  await page.goto(base+"?example=recovery&view=agent",{timeout:95000});
  const btn=(name:string)=>page.getByRole("button",{name,exact:true});
  const go=(name:string)=>page.getByRole("link",{name,exact:true});
  const field=(name:string)=>page.getByRole("spinbutton",{name,exact:true});
  const shift=field("Shift (pp)");
  async function capture(stage:string,selector:string){
    await page.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(resolve));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/handoff-"+stage+"-"+width+".png",animations:"disabled"});
    expect(errors).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const excess=await page.locator(".handoff-grid,.handoff-form,.handoff-steps,.handoff-facts,.handoff-line,.handoff-evidence,.handoff-content,.handoff-command").evaluateAll(
      rows=>rows.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    expect(excess).toEqual([]);
  }
  async function download(name:string){
    const [event]=await Promise.all([page.waitForEvent("download"),go(name).click()]);
    return JSON.parse(readFileSync(await event.path(),"utf8"));
  }
  const status=(label:string)=>expect(page.locator(".handoff-run [role=status]").first()).toHaveText(label,{timeout:80000});
  await status("Study plan");
  await expect(btn("Stop at report")).toHaveAttribute("aria-pressed","true");
  const run=btn("Run study");
  await expect(run).toBeEnabled();
  await capture("plan",".handoff-grid");
  if(width===1440||width===390){
    await run.click();
    await status("Hold for review");
    await expect(btn("Retest proposal")).toHaveCount(0);
    expect(await download("Export result")).toMatchObject({reason:"uncertain",status:"held",shift:15});
    await capture("held",".handoff-evidence");
    await btn("Edit assignment").click();
  }
  await shift.fill("10");
  await btn("Retest in draft").click();
  await expect(btn("Run and retest")).toBeEnabled();
  await shift.fill("11");
  await shift.fill("10");
  await expect(btn("Stop at report")).toHaveAttribute("aria-pressed","true");
  const initial=await download("Save request");
  expect(initial).toMatchObject({format:"fabric1.study.v1",mix:[70,20,10],shift:10});
  expect(initial.draft).toBeUndefined();
  await run.click();
  await status("Proposal ready");
  await capture("proposal",".handoff-evidence");
  const checkpoint=await download("Save checkpoint");
  expect(checkpoint.source).toMatchObject(initial.source);
  expect(checkpoint.source.expected).toMatch(/^[a-f0-9]{64}$/);
  expect(checkpoint.draft).toBeUndefined();
  if(width===1440||width===320){
    await btn("Inspect checkpoint").click();
    await status("Study plan");
    const raw=page.getByRole("textbox",{name:/Study JSON/});
    expect(JSON.parse(await raw.inputValue())).toEqual(checkpoint);
    await raw.fill(JSON.stringify({...checkpoint,draft:true}));
    await expect(run).toBeDisabled();
    await expect(go("Save request")).toHaveCount(0);
    await raw.fill(JSON.stringify({...checkpoint,shift:9}));
    await btn("Retest in draft").click();
    await btn("Run and retest").click();
    await status("Study stopped");
    expect(await download("Export result")).toMatchObject({reason:"different_evidence",steps:[{tool:"get_evaluation",ok:false}]});
    await btn("Edit assignment").click();
    await page.locator(".handoff-form input[type=file]").setInputFiles({
      name:"transfer.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(checkpoint))
    });
    await expect(run).toBeEnabled();
    expect(await download("Save request")).toEqual(checkpoint);
    await btn("Retest in draft").click();
    await capture("input",".handoff-steps");
    await btn("Run and retest").click();
  }else{
    await btn("Retest proposal").click();
  }
  await status("New draft checked");
  await expect(page.locator(".handoff-steps [data-step=Complete]")).toHaveCount(3);
  await expect(page.locator(".handoff-evidence")).toHaveCount(2);
  await capture("checked",".handoff-evidence");
  const tracking=page.locator(".study-metrics");
  await tracking.locator("summary").click();
  await expect(tracking.getByRole("table",{name:"Observed call times"})).toContainText("Retest");
  await expect(tracking).toContainText("3,072");
  const numeric=await download("Download MLflow evidence");
  expect(numeric).toMatchObject({format:"fabric1.schedule-metrics.v1",batch:0,calls:3,comparisons:1});
  expect(numeric.rows[0].readings.map((r:{verdict:string})=>r.verdict)).toEqual(["review","unchanged"]);
  expect(JSON.stringify(numeric)).not.toMatch(/bp_|ev_|[0-9a-f]{64}|version|desk|workspace|service/i);
  await capture("metrics",".study-metrics");
  await tracking.locator("summary").click();
  const file=await download("Export result");
  expect(file).toMatchObject({format:"fabric1.study-result.v1",status:"confirmed",mix:[70,20,10],shift:10,
    initial:{verdict:"review",...checkpoint.source},confirmation:{verdict:"unchanged",paths:2,losses:0}});
  expect(file.confirmation.version).not.toBe(file.initial.version);
  expect(await download("Save request")).toEqual(checkpoint);
  if(width===390||width===1440){
    await go("Version "+file.confirmation.version.slice(3,11)).click();
    await expect(page.getByText("Parent proposal checked")).toBeVisible();
    await page.goto(base+"?report="+file.confirmation.report);
    const release=page.getByRole("region",{name:"Draft confirmation"});
    await expect(release).toContainText("Every path clears",{timeout:70000});
    await expect(btn("Publish this version")).toBeVisible();
    await capture("release","[aria-label='Draft confirmation']");
    await go("Inspect draft evidence").click();
  }else await go("Inspect confirmation").click();
  await expect(page.getByRole("region",{name:"Path evidence"})).toBeVisible({timeout:90000});
  await expect(shift).toHaveValue("10");
  await expect(page).toHaveURL(new RegExp(file.confirmation.expected));
  expect(errors).toEqual([]);
});

for(const width of [1440,390])test("delegates a goal in stages with a reference-only checkpoint at "+width,async({page})=>{
  test.setTimeout(180000);
  page.setDefaultTimeout(55000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("API request");});
  await page.setViewportSize({width,height:width>1000?1030:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/evaluations?view=agent",{timeout:95000});
  const btn=(name:string)=>page.getByRole("button",{name,exact:true});
  await btn("Goal").click();
  await page.getByRole("textbox",{name:"Name",exact:true}).fill("Equipment repair");
  await page.getByRole("textbox",{name:"Goal",exact:true}).fill("Check a confidential work ticket and prepare a recommendation for an engineer");
  await page.getByRole("textbox",{name:/Independent checks/}).fill("Check safety limits\nCheck parts availability\nVerify the crew plan");
  await btn("Retest in draft").click();
  await expect(page.locator(".handoff-steps li")).toHaveCount(4);
  if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/handoff-goal-"+width+".png",animations:"disabled"});
  await btn("Run one step").click();
  await expect(page.getByText("Checkpoint ready",{exact:true})).toBeVisible();
  const [d]=await Promise.all([page.waitForEvent("download"),page.getByRole("link",{name:"Save checkpoint"}).click()]);
  const cp=readFileSync(await d.path(),"utf8");
  expect(cp).not.toMatch(/confidential|Equipment|availability|draft|policy/);
  expect(JSON.parse(cp).source.report).toMatch(/^ev_/);
  await btn("Continue study").click();
  await expect(page.locator(".handoff-evidence")).toBeVisible();
  await expect(page.locator(".handoff-steps li")).toHaveCount(1);
  await expect(page.getByRole("button",{name:"JSON",exact:true})).toHaveAttribute("aria-pressed","true");
  expect(JSON.parse(await page.getByRole("textbox",{name:/Study JSON/}).inputValue())).toEqual(JSON.parse(cp));
  expect(errors).toEqual([]);
});
