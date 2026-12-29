import {readFile,writeFile} from "node:fs/promises";
import {expect,test,type Locator} from "@playwright/test";

for(const width of [1440,390,1024,320])test("compares grouped routing trials and registers a paired study at "+width,async({page})=>{
  test.setTimeout(180000);
  page.setDefaultTimeout(35000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/api/"))errors.push("unexpected server request");});
  await page.addInitScript(t=>localStorage.setItem("theme",t),width===1024?"light":"dark");
  await page.setViewportSize({width,height:width<768?844:990});
  const root=page.locator(".family-review");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const link=(name:string)=>page.getByRole("link",{name,exact:true});
  const dir=process.env.FABRIC1_SCREENSHOTS;
  const output=dir+"/agreement-"+width;
  const shot=async (name:string,where?:Locator)=>{
    if(where)await where.evaluate(n=>n.scrollIntoView({block:"center"}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    if(dir)await page.screenshot({path:output+"-"+name+".png",animations:"disabled"});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    const wide=await page.locator(".family-review,.family-key,.family-notes,.family-series,.family-readout,.family-review .cloud-modes,.family-fields")
      .evaluateAll(ns=>ns.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
    expect(wide).toEqual([]);
    expect(errors).toEqual([]);
  };
  const exportFile=async()=>{
    const [file]=await Promise.all([page.waitForEvent("download"),link("Export aggregates").click()]);
    expect(file.suggestedFilename()).toBe("fabric1-agreement.json");
    const data=await readFile(await file.path(),"utf8");
    expect(data).not.toMatch(/order-dispute|support|access|billing|charg|labelId|project|prompt|expected|bp_|bm_/i);
    return JSON.parse(data);
  };
  const words=async(selector:string)=>root.locator(selector).allTextContents();
  const read=async()=>({notes:await words(".family-notes:first-child>small"),headline:await words(".family-notes:first-child>p"),
    coverage:await words(".family-series>div:first-child>*"),balance:await words(".family-series>small"),
    rows:await words("tbody tr>*"),extra:await words(".family-notes>p")});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/evaluations?view=answers",{waitUntil:"domcontentloaded",timeout:85000});
  await button("Try 96 routing trials").click();
  await expect(root).toContainText("The result reverses");
  await expect(root).toContainText("12/24 → 20/24");
  await expect(root).toContainText("12/13 → 9/13");
  const study=await exportFile();
  expect(study).toMatchObject({method:"review.family.v1",reference:"registered",reason:"regression",review:false,
    all:{cases:{gains:12,losses:4,both:8,neither:0},families:{gains:1,losses:4,both:8,neither:0,p:.375},
      candidate:{observations:48,reliable:9,correct:40},baseline:{correct:24,reliable:12}},
    development:{candidate:{families:5,reliable:4}},holdout:{candidate:{families:8,reliable:5},baseline:{reliable:8}}});
  await shot("all",root.locator(".family-series").first());
  const all=await read();
  await root.getByRole("button",{name:"Development"}).click();
  await expect(root).toContainText("4/5 → 4/5");
  await shot("development",root.getByRole("table"));
  const development=await read();
  await root.getByRole("button",{name:"Holdout"}).click();
  await expect(root).toContainText("8/8 → 5/8");
  await shot("holdout",root.locator(".family-series").last());
  await root.locator("summary").click();
  await shot("method",root.locator("details"));
  const holdout=await read();
  expect(await exportFile()).toEqual(study);
  if(dir)await writeFile(output+".json",JSON.stringify({all,development,holdout,study},null,2));
  await button("Regressions").click();
  await expect(page.getByRole("heading",{name:"Cases / 4",exact:true})).toBeVisible();
  await link("All tests").click();
  await link("New answer test").click();
  await page.getByPlaceholder("Support routing accuracy").fill("Accessory comparison");
  await page.getByRole("checkbox",{name:"Compare case families"}).check();
  await expect(page.getByText("Choose a published baseline for the family comparison.")).toBeVisible();
  await button("Version").click();
  await page.getByRole("menuitemradio",{name:/Expanded routing/}).first().click();
  await button("Baseline").click();
  await page.getByRole("menuitemradio",{name:/Keyword routing/}).first().click();
  const toggle=page.locator("summary").filter({hasText:"Import cases"});
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  await expect(page.locator("input[type=file]")).toBeVisible();
  const upload=(items:unknown)=>page.locator("input[type=file]").setInputFiles({name:"cases.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(items))});
  const cases=[{input:"New charge was wrong",expected:"Billing",family:"order-dispute"},{input:"New charger is broken",expected:"Support",family:"missing-accessory"}];
  await upload([cases[0],{...cases[1],extra:1}]);
  await expect(page.getByText(/Include a family string/)).toBeVisible();
  await upload(cases);
  await expect(page.getByLabel("Family key 1")).toHaveValue("order-dispute");
  await expect(page.getByText("2 families · 1 development · 1 holdout")).toBeVisible();
  await page.getByLabel("Family key 2").fill(" ORDER-DISPUTE ");
  await expect(button("Register test")).toBeDisabled();
  await page.getByLabel("Family key 2").fill("missing-accessory");
  await page.getByLabel("Minimum reliability (%)").fill("101");
  await expect(button("Register test")).toBeDisabled();
  await page.getByLabel("Minimum reliability (%)").fill("65");
  await button("Reference answers").click();
  await page.getByRole("menuitemradio",{name:"Independently reviewed"}).click();
  await shot("form",page.getByLabel("Family key 1"));
  await button("Register test").click();
  await expect(page.getByText(/minimum holdout lower bound is 65%/)).toBeVisible();
  await expect(link("Export aggregates")).toHaveCount(0);
  await button("Launch 4 projects").click();
  await button("Confirm launch").click();
  await expect(root).toContainText("Declared independently reviewed");
  const saved=await exportFile();
  expect(saved).toMatchObject({reference:"reviewed",minimum:65,reason:"regression",all:{families:{gains:1,losses:1}}});
  await shot("new",root.locator(".family-series").first());
});
