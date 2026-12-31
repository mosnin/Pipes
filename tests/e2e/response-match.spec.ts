import {chooseOption} from "./choose-option";
import {readFile,writeFile} from "node:fs/promises";
import {test,expect} from "@playwright/test";

test.describe.configure({mode:"parallel"});
for(const width of [1440,390,1024,320])test("distinguishes two desks on a handoff and rechecks a saved response relation at "+width,async({page})=>{
  test.setTimeout(280000);
  page.setDefaultTimeout(32000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.method()!=="GET"||new URL(r.url()).pathname.startsWith("/api/"))errors.push(new URL(r.url()).pathname);});
  await page.addInitScript(theme=>{if(location.protocol!=="about:")localStorage.setItem("theme",theme);},width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<1000?844:964});
  const base=(process.env.FABRIC1_PREVIEW??"/preview")+"#";
  const panel=page.locator(".st-scroll.eq");
  const button=(name:string)=>panel.getByRole("button",{name,exact:true});
  const go=(name:string)=>button(name).click();
  const caps=process.env.FABRIC1_SCREENSHOTS;
  const evidence:Record<string,unknown>={};
  const status=panel.locator(".iv-nav [role=status]");
  const wait=async()=>expect(panel).toHaveAttribute("aria-busy","false",{timeout:50000});
  const capture=async(id:string,anchor=".eq-grid")=>{
    await wait();
    await page.mouse.move(1,1);
    if(width<1080||anchor!==".eq-grid")await panel.locator(anchor).first().evaluate(el=>el.scrollIntoView({block:"start"}));
    const row=await panel.evaluate(n=>{
      const text=(sel:string)=>[...n.querySelectorAll(sel)].map(e=>e.textContent);
      return {
        width:document.documentElement.scrollWidth,inner:innerWidth,
        excess:[n,...n.querySelectorAll(".eq-detail,.eq-editor,.eq-graph,.eq-addresses,.eq-fields,.eq-values,.eq-layout,.eq-scale,.eq-path,.eq-editor section,.eq-schedule,.eq-graph svg")]
          .filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.getAttribute("class")),
        displaced:[...n.querySelectorAll("td button,.eq-detail .eq-addresses strong")].filter(e=>{
          const p=e.parentElement!.getBoundingClientRect(),b=e.getBoundingClientRect();
          return b.left<p.left-1||b.right>p.right+1||b.top<p.top-1||b.bottom>p.bottom+1;
        }).map(e=>e.textContent),
        status:text(".iv-nav [role=status]"),cells:text("aside .eq-grid button"),
        active:text("aside .eq-grid [aria-pressed=true]"),action:text(".eq-path strong"),bands:text(".eq-bands span"),
        reads:text(".eq-values b"),times:text(".eq-axis strong"),fixed:text(".eq-detail>.eq-addresses strong"),
        plots:[...n.querySelectorAll(".eq-scale path")].map(p=>p.getAttribute("d")),
        proof:[...n.querySelectorAll(".eq-proof tbody tr")].map(tr=>[...tr.children].map(q=>q.textContent))
      };
    });
    expect(row.width).toBeLessThanOrEqual(row.inner+1);
    expect(row.excess).toEqual([]);
    expect(row.displaced).toEqual([]);
    evidence[id]=row;
    if(caps)await page.screenshot({path:caps+"/match-"+width+"-"+id+".png",animations:"disabled"});
  };
  const load=(q:object)=>panel.locator('input[type="file"]').setInputFiles({
    name:"verified.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(q))
  });
  await page.goto(base+"/studio?example=handoff&view=stability&panel=match",{waitUntil:"domcontentloaded",timeout:85000});
  await expect(status).toContainText("2 of 8 differ",{timeout:55000});
  await expect(status).toContainText("1 only after switching");
  const values=panel.locator(".eq-values b");
  await expect(values.first()).toHaveText("−2.03003");
  await expect(panel.locator(".eq-bands span")).toHaveText(["Staff","Work"]);
  const matrix=panel.locator(".eq-layout aside tbody button");
  await expect(matrix).toHaveText(["1 shift","Same","Same","Same","Fixed","Same","Same","Same"]);
  await capture("matrix");
  await capture("handoff",".eq-path");
  const time=panel.getByRole("slider",{name:"Response time"});
  await time.press("Home");
  await expect(values).toHaveText(["1","1","0"]);
  await time.press("End");
  await panel.getByText("Test other durations",{exact:true}).click();
  const visits=panel.locator(".eq-schedule input");
  await visits.first().fill("0.5");
  await go("Run trace");
  await expect(panel.getByRole("alert")).toContainText("minimum hold");
  await visits.first().fill("2");
  await go("Run trace");
  await expect(time).toHaveAttribute("aria-valuetext","3 h",{timeout:40000});
  await capture("longer",".eq-graph");
  await go("Proof");
  await expect(panel.locator(".eq-proof tbody tr[data-hit=true]")).toHaveCount(4);
  await capture("columns",".eq-proof");
  const [download]=await Promise.all([page.waitForEvent("download"),go("Export check")]);
  expect(download.suggestedFilename()).toBe("response-check.json");
  const file=JSON.parse(await readFile(await download.path(),"utf8"));
  expect(file).toMatchObject({format:"fabric1.response-check.v1",external_action_authorized:false,
    report:{total:8,different:2,onlyAfterSwitch:1}});
  await go("Comparison");
  await matrix.nth(4).press("Enter");
  await expect(panel.locator(".eq-path strong")).toHaveText("Fixed difference");
  await capture("visible",".eq-path");
  await matrix.nth(3).click();
  await expect(panel.locator(".eq-path strong")).toHaveText("Same response");
  await capture("west",".eq-path");
  await go("Candidate");
  await capture("candidate",".eq-editor");
  await panel.getByRole("spinbutton",{name:"Candidate east.gain"}).fill("4");
  await go("Compare designs");
  await expect(status).toContainText("0 of 8 differ");
  await capture("same");
  await go("Candidate");
  await chooseOption(panel.getByRole("button",{name:"east.pool",exact:true}),"metered");
  await go("Compare designs");
  await expect(panel.locator(".st-header p")).toContainText("2 inputs");
  await expect(panel.locator("aside")).toContainText("4 → 5 states");
  await expect(status).toContainText("0 of 8 differ");
  await expect(values).toHaveText(["0.367879","0.367879","0"]);
  await capture("metered");
  await go("Candidate");
  await chooseOption(panel.getByRole("button",{name:"east.pool",exact:true}),"slower");
  await go("Compare designs");
  await expect(status).toContainText("2 of 8 differ");
  await capture("slower");
  await go("Candidate");
  await panel.getByRole("checkbox",{name:"Include allowed regime changes"}).uncheck();
  await go("Compare designs");
  await expect(status).toContainText("1 of 8 differ");
  await capture("fixed");
  await load({...file,report:{...file.report,different:0}});
  await expect(panel.getByRole("alert")).toContainText("changed");
  await load(file);
  await expect(status).toContainText("2 of 8 differ");
  await capture("restored");
  await go("Regime changes");
  await expect(page.getByRole("heading",{name:"Regime changes",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Compare responses",exact:true}).click();
  await expect(status).toContainText("2 of 8 differ");
  expect(errors).toEqual([]);
  if(caps)await writeFile(caps+"/match-"+width+".json",JSON.stringify(evidence));
});
