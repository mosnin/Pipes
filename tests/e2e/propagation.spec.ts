import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("propagates persistent loads, previews revisions and rejects a changed sample at "+width,async({page})=>{
  test.setTimeout(210000);
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const start=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=rework&view=stability&panel=propagation";
  const root=page.locator(".st-scroll.pg");
  const by=(name:string|RegExp)=>root.getByRole("button",{name,exact:typeof name==="string"});
  const field=(name:string)=>root.getByLabel(name,{exact:true});
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const wait=()=>expect(root).toHaveAttribute("aria-busy","false");
  const shot=async(id:string,sel?:string)=>{
    await wait();
    await page.mouse.move(0,1);
    if(sel)await root.locator(sel).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>{el.scrollTop=0;});
    const data=await root.evaluate(el=>{
      const nodes=(s:string)=>[...el.querySelectorAll<HTMLElement>(s)].filter(v=>v.getClientRects().length);
      const content=(s:string)=>nodes(s).map(x=>x.innerText);
      const excess=nodes(".pg,.pg-grid,.pg-line,.pg-panel,.pg-summary,.pg-states button,.pg-source,.pg-preview,.pg-edit,.pg-forecast,.pg-stats,.pg-plot,.pg-time,.pg-layout,.st-header").filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>x.className);
      return {width:document.documentElement.scrollWidth,root:el.scrollWidth-el.clientWidth,excess,
        headings:content("h2,h3"),labels:content(".pg-summary"),stats:content(".pg-stats>div"),
        forecast:content(".pg-forecast"),preview:content(".pg-preview"),states:content(".pg-states button"),
        times:content(".pg-time"),range:content(".pg-range"),chart:content(".pg-plot>.pg-line"),
        rows:content(".pg-source"),matrix:content(".pg-grid td"),marks:content("[data-pg]"),
        bars:nodes(".pg-level span").map(x=>x.style.width),
        edits:nodes("input").map(n=>[n.getAttribute("aria-label"),(n as HTMLInputElement).value])};
    });
    evidence[id]=data;
    if(caps)await page.screenshot({path:caps+"/load-"+width+"-"+id+".png",animations:"disabled"});
    expect.soft(data.width,id).toBeLessThanOrEqual(width+1);
    expect.soft(data.root,id).toBeLessThanOrEqual(2);
    expect.soft(data.excess,id).toEqual([]);
  };
  const summary=root.locator(".pg-summary");
  const stats=root.locator(".pg-stats");
  const save=async()=>{
    const [f]=await Promise.all([page.waitForEvent("download"),by("Export report").click()]);
    return readFile(await f.path());
  };
  const open=async(contents:Buffer)=>{
    await root.locator("input[type=file]").setInputFiles({name:"test.json",mimeType:"application/json",buffer:contents});
  };
  await page.goto(start);
  await expect(summary).toContainText("3 can breach");
  await expect(stats).toContainText("9.6");
  await expect(root.locator(".pg-time")).toContainText("16.500563435");
  await shot("response");
  const orig=await save();
  const data=JSON.parse(orig.toString());
  expect(data.proof.status).toBe("breach");
  await field("Envelope sample").press("Home");
  await field("Envelope sample").press("ArrowRight");
  await expect(field("Envelope sample")).toHaveValue("1");
  await by("Fractions").click();
  await expect(stats).toContainText("48/5");
  await expect(root.locator(".pg-time")).toContainText("2214668135/134217728");
  await shot("fraction",".pg-panel");
  await by("Inspect relay.work").click();
  await expect(stats).toContainText("59/10");
  await shot("relay");
  await by("Inspect east.intake.work").click();
  await by("Trace contributions").click();
  await expect(stats).toContainText("15/22");
  await expect(root.locator(".pg-source").first()).toContainText("44/7");
  await shot("contributions");
  await expect(root.locator(".pg-grid td").first()).toHaveText("44/7");
  await shot("paths",".pg-grid");
  if(width<600){
    await by("Later").click();
    await expect(root.locator(".pg-grid th[scope=col]").nth(1)).toHaveText("west.intake.work");
    await shot("more",".pg-grid");
    await by("Earlier").click();
  }
  await by("Direct rate").click();
  await expect(root.locator(".pg-grid td").first()).toHaveText("-1");
  await shot("direct",".pg-grid");
  await by("Signed gain").click();
  await expect(root.locator(".pg-grid td").first()).toHaveText("22/7");
  await shot("gain",".pg-grid");
  await by("Compare changes").click();
  await expect(stats).toContainText("8/9");
  await shot("threshold");
  await by("Test west.repeat").click();
  await expect(root.locator(".pg-panel")).toContainText("endpoint still exceeds");
  await expect(by("Preview setting")).toHaveCount(0);
  await shot("insufficient");
  await by("Test share").click();
  await by("Preview setting").click();
  await expect(summary).toContainText("Within limits");
  await expect(root.locator(".pg-preview")).toContainText("share");
  await root.locator(".pg-preview summary").click();
  await expect(root.locator(".pg-forecast")).toHaveCount(5);
  await shot("forecast");
  await root.locator(".pg-preview summary").click();
  await by("Evidence").click();
  await expect(root).toContainText("Contraction certificate");
  await shot("certificate");
  const after=await save();
  const edited=JSON.parse(after.toString());
  expect(edited.proof.env.bound).toEqual(data.proof.options[0].forecast);
  await by("Discard preview").click();
  await expect(summary).toContainText("3 can breach");
  await by("Edit loads").click();
  await field("Rate 1 · task/h").fill("0.25");
  await shot("loads");
  await by("Remove west.repeat").click();
  await by("Preview loads").click();
  await expect(summary).toContainText("Within limits");
  await shot("lighter");
  await by("Use in model").click();
  await expect(root.locator(".pg-preview")).toHaveCount(0);
  await expect(summary).toContainText("Within limits");
  await expect(root.getByRole("alert")).toHaveCount(0);
  await shot("stored");
  data.proof.clock.samples[3].values[0][0]="2";
  await open(Buffer.from(JSON.stringify(data)));
  await expect(root.getByRole("alert")).toContainText("file changed");
  await expect(summary).toContainText("Within limits");
  await shot("rejected");
  await open(orig);
  await expect(root.locator(".pg-preview")).toContainText("Imported report");
  await expect(summary).toContainText("3 can breach");
  await by("Open model").click();
  await expect(root.locator(".pg-preview")).toHaveCount(0);
  await expect(summary).toContainText("3 can breach");
  await shot("restored");
  await by("Stability").click();
  await expect(root).toHaveCount(0);
  await page.getByRole("button",{name:"Propagation",exact:true}).click();
  await expect(summary).toContainText("3 can breach");
  if(caps)await writeFile(caps+"/load-"+width+".json",JSON.stringify(evidence));
  expect(errors).toEqual([]);
});
