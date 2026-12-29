import {expect,test} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("chooses startup layouts on noisy readings and replays the plan at "+width,async({page})=>{
  test.setTimeout(210000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const demo=(process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=yard&view=wiring";
  const root=page.locator(".st-scroll.fw");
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
      const values=nodes(".fp input").map(n=>[n.getAttribute("aria-label"),(n as HTMLInputElement).value,(n as HTMLInputElement).checked]);
      return {width:document.body.scrollWidth,root:el.scrollWidth-el.clientWidth,
        excess:nodes(".fp,.fp-layout,.fp-main,.fp-settings,.fp-signals,.fp-measure,.fp-decision,.fp-title,.fp-notes").filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className),
        summary:content(".pg-summary"),headline:content(".fp-heading"),cases:content(".fp-table tbody tr"),values,
        decision:content(".fp-decision"),notes:content(".fp-notes details[open]"),headers:content("h3"),issues:content("[role=alert]")};
    });
    evidence[id]=data;
    if(caps)await page.screenshot({path:caps+"/fallbacks-"+width+"-"+id+".png",animations:"disabled"});
    expect.soft(data.width,id).toBeLessThanOrEqual(width+1);
    expect.soft(data.root,id).toBeLessThanOrEqual(2);
    expect.soft(data.excess,id).toEqual([]);
  };
  const summary=root.locator(".pg-summary"),head=root.locator(".fp-heading"),answer=root.locator(".fp-decision");
  const save=async()=>{
    const [f]=await Promise.all([page.waitForEvent("download"),by("Export plan").click()]);
    return readFile(await f.path());
  };
  const proof=async(label:string)=>{
    const [f]=await Promise.all([page.waitForEvent("download"),by("Lean proof").click()]);
    const text=await readFile(await f.path(),"utf8");
    expect(text).toContain(label==="noisy"?"theorem safeMatch":"theorem noPlan");
    if(caps)await writeFile(caps+"/fallbacks-"+width+"-"+label+".lean",text);
  };
  const open=async(contents:Buffer)=>{
    await root.locator("input[type=file]").setInputFiles({name:"startup.json",mimeType:"application/json",buffer:contents});
  };
  async function noise(n:string){
    for(const name of ["east","north","west"])await field("Error of "+name+".load").fill(n);
  }
  await page.goto(demo+(width===1440?"":"&panel=fallbacks"));
  await expect(summary).toContainText("36 / 36 tested",{timeout:65000});
  if(width===1440){
    await by("Fallbacks").click();
    await expect(head).toContainText("One fixed layout");
    await shot("fixed");
    await by("Rotate loads").click();
  }
  await expect(head).toContainText("4 startup layouts",{timeout:45000});
  await expect(head).toContainText("east.load + north.load");
  await expect(head).toContainText("9.5947 K");
  await expect(summary).toContainText("0 passing");
  await expect(answer).toContainText("Nominal, Load 2");
  await shot("choice");
  await shot("cases",".fp-main");
  await expect(root.locator(".fp-table tbody tr")).toHaveCount(6);
  if(width<800){
    await by("Set limits").click();
    await shot("limits",".fp-settings");
    await by("Show results").click();
  }
  await field("Reading budget").fill("1");
  await expect(head).toContainText("Over budget");
  await shot("budget",".fp-main");
  await by("Try 6 layouts · budget 2").click();
  await expect(head).toContainText("4 startup layouts");
  await expect(field("Reading budget")).toHaveValue("2");
  await field("Reading budget").fill("-1");
  await expect(root.getByRole("alert")).toContainText("integer costs");
  await expect(by("Export plan")).toBeDisabled();
  await by("Reset").click();
  await noise("12");
  await expect(head).toContainText("Readings overlap");
  await expect(head).toContainText("Load 1 and Load 2");
  await shot("overlap",".fp-main");
  await proof("blocked");
  const blocked=await save();
  expect(JSON.parse(blocked.toString()).report.plan.result.status).toBe("ambiguous");
  await noise("5");
  await expect(head).toContainText("east.load + west.load");
  await expect(answer).toContainText("#22");
  await field("east.load").fill("19");
  await expect(answer).toContainText("Nominal, Load 1");
  await shot("decision",".fp-heading");
  await field("west.load").fill("17");
  await expect(answer).toContainText("Outside tested ranges");
  await shot("outside",".fp-notes");
  await field("west.load").fill("");
  await expect(answer).toContainText("Enter every required reading");
  await field("west.load").fill("9");
  await proof("noisy");
  const saved=await save(),exported=JSON.parse(saved.toString());
  expect(exported.report.plan.result.chosen.ranks).toEqual([22,22,14,35,27,27]);
  if(caps){
    await writeFile(caps+"/fallbacks-"+width+"-noisy.json",saved);
    await writeFile(caps+"/fallbacks-"+width+"-blocked.json",blocked);
  }
  await by("Inspect links").click();
  await expect(root.locator(".fw-head")).toContainText("#22");
  await expect(by("Review draft")).toHaveCount(0);
  await by("Fallbacks").click();
  await expect(field("Error of east.load")).toHaveValue("5");
  await by("Inspect Load 3 layout 35").click();
  await expect(root.locator(".fw-head")).toContainText("#35");
  await by("Fallbacks").click();
  exported.report.plan.routes[0].rank=2;
  await open(Buffer.from(JSON.stringify(exported)));
  await expect(root.getByRole("alert")).toContainText("does not match");
  await shot("tamper");
  await open(blocked);
  await expect(root.locator(".pg-preview")).toContainText("Replayed file");
  await expect(head).toContainText("Readings overlap");
  await by("Discard preview").click();
  await open(saved);
  await expect(root.locator(".pg-preview")).toContainText("Replayed file");
  await expect(field("Error of north.load")).toBeDisabled();
  await shot("replay");
  await by("Open model").click();
  await expect(head).toContainText("east.load + west.load");
  await expect(field("Error of north.load")).toBeEnabled();
  await expect(field("Error of north.load")).toHaveValue("5");
  await shot("restored");
  if(caps)await writeFile(caps+"/fallbacks-"+width+"-display.json",JSON.stringify(evidence));
  expect(errors).toEqual([]);
});
