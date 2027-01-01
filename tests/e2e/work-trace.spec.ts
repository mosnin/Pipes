import { expect,test } from "@playwright/test";
import {writeFile} from "node:fs/promises";

for(const width of [1440,390,1024,320])test("traces shared delivery references, replays omissions and reverses the project at "+width,async({page})=>{
  test.setTimeout(150000);
  const errors:string[]=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<800?844:964});
  const root=page.locator(".wt");
  const by=(name:string|RegExp)=>root.getByRole("button",{name,exact:typeof name==="string"});
  const start=(process.env.FABRIC1_PREVIEW??"/preview")+"#/map?view=trace&example=dispatch";
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const summary=root.locator(".wt-summary");
  const list=root.locator(".lineage-row:not(.wt-labels)");
  const route=root.locator(".wt-route li");
  const path=root.locator(".wt-route .wt-anchor");
  const shot=async(id:string,selector?:string)=>{
    await page.mouse.move(0,1);
    if(selector)await root.locator(selector).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    else await root.evaluate(el=>el.scrollIntoView({block:"start"}));
    const v=await root.evaluate(el=>{
      const nodes=(sel:string)=>[...el.querySelectorAll<HTMLElement>(sel)];
      const content=(sel:string)=>nodes(sel).map(e=>e.textContent);
      const shown=(sel:string)=>nodes(sel).filter(e=>e.getClientRects().length>0);
      const excess=shown(".wt-controls,.wt-vertical,.wt-level,.wt-point,.wt-mobile,.lineage-row,.wt-detail,.wt-inspect,.wt-route li,.wt-omit,.wt-choices,.wt-hand,.lineage-tools,.wt-start,.wt-page")
        .filter(e=>e.scrollWidth>e.clientWidth+2||e.scrollHeight>e.clientHeight+2).map(e=>e.className);
      return {
        width:document.documentElement.scrollWidth,excess,
        summary:content(".wt-summary span b"),size:content(".wt-summary small"),
        selected:content(".wt-heading h2"),path:content(".wt-route .wt-anchor"),
        required:nodes(".wt-route li").map(r=>r.dataset.required),
        rows:nodes(".lineage-row:not(.wt-labels)").map(r=>[
          r.querySelector("strong")?.textContent,r.querySelector("small")?.textContent?.split(" / ")[0],r.dataset.outcome,
          ...[...r.querySelectorAll(":scope > span")].map(e=>e.textContent)
        ]),
        diagram:shown(".wt-point,.wt-mobile").map(b=>[b.querySelector("strong")!.textContent,b.getAttribute("aria-pressed")]),
        edges:shown(".wt-field svg,.wt-vertical svg").map(s=>[s.querySelectorAll("path").length,s.querySelectorAll('path[data-on=true]').length,s.querySelectorAll('path[data-muted=true]').length])
      };
    });
    expect(v.width).toBeLessThanOrEqual(width);
    expect(v.excess).toEqual([]);
    evidence[id]=v;
    if(caps)await page.screenshot({path:caps+"/trace-"+width+"-"+id+".png",animations:"disabled"});
  };
  await page.goto(start,{waitUntil:"domcontentloaded",timeout:88000});
  await expect(summary).toContainText("7 of 7 connected",{timeout:55000});
  await expect(list).toHaveCount(7);
  await expect(path).toHaveText(["Offer ranking","Dispatch desk","Delivery promise / 12 shipments"]);
  await page.evaluate(()=>document.fonts.ready);
  await shot("impact");
  await by(/^Trace Delivery promise project/).press("Enter");
  await expect(path).toHaveText(["Offer ranking","Dispatch desk","Delivery promise","Delivery promise"]);
  await expect(route).toHaveCount(4);
  await shot("project",".wt-detail");
  await by(/^Hide Delivery promise system/).click();
  await expect(summary).toContainText("2 disconnected");
  await expect(root.locator(".wt-pathbar")).toContainText("Original route");
  await shot("loss");
  await by(/^Inspect Delivery promise \/ 12 shipments benchmark/).click();
  await expect(root.locator(".wt-pathbar")).toContainText("Shortest route");
  await by("Show original").click();
  await expect(root.locator(".wt-pathbar")).toContainText("Original route");
  await by("Show current").click();
  await expect(root.locator(".wt-pathbar")).toContainText("Shortest route");
  await shot("still",".wt-bottom");
  await by(/^Hide Dispatch desk system/).click();
  await expect(summary).toContainText("4 disconnected");
  await shot("both");
  await by("Reset test").click();
  await expect(summary).toContainText("7 of 7 connected");
  await by("Hide diagram").click();
  await expect(root.locator(".wt-map")).toHaveCount(0);
  const filter=page.getByRole("searchbox",{name:"Find a linked record"});
  await filter.fill("project:");
  await expect(list).toHaveCount(1);
  await shot("filter",".wt-bottom");
  await filter.fill("");
  await by("Show diagram").click();
  await by(/^Inspect Delivery promise project/).click();
  await root.getByText("Scope and agent request",{exact:true}).click();
  const json=root.locator(".wt-hand pre");
  await expect(json).toContainText("get_work_graph");
  const packet=JSON.parse(await json.innerText());
  expect(packet.arguments.trace).toMatchObject({
    show:"path",direction:"impact",rank:"1",original:false,omit:[],expected:expect.stringMatching(/^fwt_[a-f0-9]{64}$/)
  });
  expect(packet.arguments.focus).toMatch(/^system:/);
  expect(JSON.stringify(packet)).not.toMatch(/Offer ranking|Delivery promise|shipment|private/);
  await shot("request",".wt-hand");
  await root.getByRole("link",{name:"Trace origins",exact:true}).click();
  await expect(by("Origins")).toHaveAttribute("aria-pressed","true");
  await expect(summary).toContainText("5 of 5 connected");
  await by(/^Inspect Offer ranking system/).click();
  await expect(path).toHaveText(["Delivery promise","Delivery promise","Dispatch desk","Offer ranking"]);
  await shot("origins");
  await by("Impact").click();
  await expect(summary).toContainText("0 of 0 connected");
  await by("Origins").click();
  await expect(summary).toContainText("5 of 5 connected");
  await page.getByRole("link",{name:"Graph of work",exact:true}).last().click();
  await expect(page.getByRole("navigation",{name:"Workspace graph objects"})).toBeVisible();
  await page.getByRole("link",{name:"Trace dependencies",exact:true}).click();
  await expect(by("Impact")).toHaveAttribute("aria-pressed","true");
  await root.getByRole("link",{name:"Delivery example",exact:true}).click();
  await expect(summary).toContainText("7 of 7 connected");
  await expect(summary).toContainText("16 records");
  await shot("restored");
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/trace-"+width+".json",JSON.stringify(evidence));
});
