import {test,expect,type Locator} from "@playwright/test";
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {canonical,coverage} from "../../integrations/fabric1/assignment.mjs";
import catalog from "../../integrations/fabric1/catalog.json";
import manifest from "../../public/.well-known/admetos-app.json";

import baseline from "../../src/domain/product/contracts/pipes-2026-12-22.json";
import type {AssignmentBook} from "../../integrations/fabric1/assignment.mjs";

type Optimum={gain:number;names:string[];risk:number;bytes:number};
// Test oracle independent of the application's portfolio search. An optimum
// never needs a tool that completes no extra skill. Enumerate distinct unions
// of missing prerequisites, including the mandatory skill when requested.
function benchmark(mode:"read"|"task",writes:boolean,required?:string){
  const book=catalog.assignments as AssignmentBook;
  const live=new Map(baseline.mcp.tools.map(t=>[t.name,t.effect]));
  const keys=Object.keys(book.tools).sort().filter(k=>book.tools[k].effect!==live.get(k));
  const bits=keys.map((_,i)=>1n<<BigInt(i));
  const changes=keys.reduce((m,n,i)=>book.tools[n].effect==="read"?m:m|bits[i],0n);
  function missing(skill:string){
    const names=new Set(book.skills[skill].tools);
    const mask=keys.reduce((m,n,i)=>names.has(n)?m|bits[i]:m,0n);
    return mode==="task"?mask:mask&~changes;
  }
  const needs=Object.keys(book.skills).map(missing).filter(s=>s&&(writes||!(s&changes)));
  const plans=new Set([required?missing(required):0n]);
  function count(x:bigint){
    let total=0;
    while(x){total++;x&=x-1n;}
    return total;
  }
  for(const need of new Set(needs)){
    for(const plan of [...plans]){
      const union=plan|need;
      if(!plans.has(union)&&count(union)<=12)plans.add(union);
    }
  }
  function beats(a:Optimum,b:Optimum){
    return (b.gain-a.gain||a.risk-b.risk||a.names.length-b.names.length||a.bytes-b.bytes||
      (a.names.join(" ")<b.names.join(" ")?-1:1))<0;
  }
  const best:(Optimum|undefined)[]=Array(13).fill(undefined);
  for(const plan of plans){
    const size=count(plan);
    let gain=0;
    for(const n of needs)if((n&plan)===n)gain++;
    if((best[size]?.gain??-1)>gain)continue;
    const names=keys.filter((_,i)=>!!(plan&bits[i]));
    const p={gain,names,risk:count(plan&changes),bytes:names.reduce((sum,k)=>sum+book.tools[k].bytes,0)};
    if(!best[size]||beats(p,best[size]!))best[size]=p;
  }
  for(let i=1;i<best.length;i++){
    const before=best[i-1];
    if(before&&(!best[i]||beats(before,best[i]!)))best[i]=before;
  }
  return best;
}

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("plans declarations, intersects discovery and clears agent scope at "+width,async({page})=>{
  test.setTimeout(160000);
  page.setDefaultTimeout(24000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url());});
  await page.addInitScript(theme=>localStorage.setItem("theme",theme),width===1024?"light":"dark");
  await page.setViewportSize({width,height:940});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/map?view=product",{waitUntil:"domcontentloaded",timeout:85000});
  await page.getByRole("link",{name:"Installation coverage",exact:true}).first().click();
  const root=page.locator(".fci");
  const group=root.getByRole("group",{name:"Coverage views"});
  const button=(name:string,within=root)=>within.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const view=(name:string)=>button(name,group).click();
  const shot=async(label:string,row?:Locator)=>{
    if(row)await row.evaluate(n=>n.scrollIntoView({block:"center"}));
    else await page.locator("main").evaluate(n=>n.scrollTop=0);
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/installation-"+width+"-"+label+".png",animations:"disabled"});
    const wide=await root.locator(".fci-stats,.fci-source,.fci-options,.fci-chart,.fci-chart button,.fci-pair,.fci-bar,.fci-pad,.fci-aside,.fci-line,.fci-required,.fci-split,.fci-scroll,.fci-pins")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  };
  const counts=()=>root.locator("[data-metric]").evaluateAll(ns=>ns.map(n=>n.querySelector("dd:first-of-type")!.textContent));
  const chart=()=>root.locator("[data-limit]").evaluateAll(ns=>ns.map(n=>[n.firstElementChild!.textContent,n.lastElementChild!.textContent,
    n.querySelector("i")!.getAttribute("style"),n.getAttribute("aria-pressed")]));
  const defs=()=>root.locator("[data-definition]").evaluateAll(ns=>ns.map(n=>n.querySelector("summary>span")!.textContent));
  const safe=benchmark("task",false),changes=benchmark("task",true),reads=benchmark("read",true);
  const addition=async(plan:ReturnType<typeof benchmark>,limit:number)=>{
    const best=plan[limit]!;
    await expect(root.locator(".fci-outcome-count")).toHaveAttribute("data-adds",String(best.gain));
    expect(await defs()).toEqual(best.names);
    expect(await root.locator("[data-limit]").evaluateAll(ns=>ns.map(n=>n.getAttribute("data-count"))))
      .toEqual(plan.map(v=>String(v?.gain??"-")));
  };
  const limit=(n:number)=>root.locator('[data-limit="'+n+'"]').click();
  const upload=(label:string,value:unknown)=>root.getByLabel(label,{exact:true}).setInputFiles({
    name:"input.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))
  });
  await addition(safe,4);
  const saved=await counts(),first=await chart(),bundle=await defs();
  expect(bundle).toEqual(safe[4]!.names);
  await shot("budget");
  const effects=root.getByRole("switch",{name:"Include operations with side effects"});
  await effects.click();
  await addition(changes,4);
  const changed=await chart(),writes=await defs();
  await limit(12);
  await addition(changes,12);
  await shot("extended",root.locator(".fci-summary"));
  await go("Reading only");
  await expect(effects).toBeDisabled();
  await addition(reads,12);
  const reading=await chart();
  await go("Full skill");
  await effects.click();
  await limit(0);
  await go("Choose required skills");
  await root.getByPlaceholder("Find skill or tool").fill("plan_repairs");
  await root.locator('[data-row="plan-repairs"]').click();
  await go("Require in plan");
  await shot("skill",root.locator(".fci-split"));
  await view("Review plan");
  await expect(root).toContainText("at least 1");
  await limit(4);
  await expect(root.locator('[data-definition="plan_repairs"]')).toBeVisible();
  await addition(benchmark("task",false,"plan-repairs"),4);
  const pinned=await chart();
  await shot("pinned",root.locator(".fci-pins"));
  await go("Remove plan-repairs");
  await view("Areas");
  await root.getByPlaceholder("Find area or tool").fill("installation coverage");
  await root.locator('[data-row="installation"]').click();
  await expect(root).toContainText("No direct tools");
  await view("Contracts");
  await root.locator('[data-contract="published"]').click();
  await expect(root.locator(".fci-records")).toContainText("14 missing");
  const sections=await root.locator(".fci-contracts button>span:nth-child(2)").allTextContents();
  await shot("contracts",root.locator(".fci-records"));
  await root.getByText("Evidence and export",{exact:true}).click();
  const done=page.waitForEvent("download");
  await go("Export comparison");
  const file=JSON.parse(await readFile(await (await done).path(),"utf8"));
  expect(file.external_action_authorized).toBe(false);
  await go("Compare this build");
  await expect(root).toContainText("Manifest matches");
  const all=await counts();
  await upload("Declaration file",{...file,reference:"malformed-private-value"});
  await expect(root.getByRole("alert")).toContainText("comparison retained");
  await expect(root).not.toContainText("malformed-private-value");
  const book=catalog.assignments;
  const kit=createHash("sha256").update(canonical(book)).digest("hex");
  const found=new Map(Object.entries(book.tools).map(([name,tool])=>[name,tool.proof]));
  found.delete("plan_repairs");
  found.set("simulate_assembly","different");
  const visible=coverage(book as Parameters<typeof coverage>[0],"Admetos",found,kit,Date.now())!;
  await upload("Discovery report",visible);
  await expect(root).toContainText("Admetos listing");
  const scoped=await counts();
  expect(scoped[0]).toBe(visible.matched+" / "+manifest.mcp.tools.length);
  expect(scoped[1]).toBe(visible.task+" / "+visible.skills);
  await view("Review plan");
  await expect(root.locator("[data-definition]")).toHaveCount(2);
  await shot("visibility",root.locator(".fci-stats"));
  await upload("Declaration file",file);
  await expect(root).toContainText("Saved release");
  await expect(root).not.toContainText("Admetos listing");
  expect(await counts()).toEqual(saved);
  await addition(safe,4);
  await shot("source",root.locator(".fci-source"));
  if(process.env.FABRIC1_SCREENSHOTS)await writeFile(process.env.FABRIC1_SCREENSHOTS+"/installation-"+width+".json",
    JSON.stringify({saved,first,bundle,changed,writes,reading,pinned,sections,all,scoped,file,visible}));
});
