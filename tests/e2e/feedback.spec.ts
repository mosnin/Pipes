import { expect, test, type Page } from "@playwright/test";

async function open(page:Page,width:number,start="/systems?network=dispatch") {
  test.setTimeout(90000);
  page.setDefaultTimeout(15000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{ if(new URL(r.url()).pathname.startsWith("/api/"))errors.push(r.url()); });
  await page.addInitScript(()=>localStorage.setItem("theme","dark"));
  await page.setViewportSize({width,height:width>600?950:844});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#"+start,{timeout:65000});
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const link=(name:string)=>page.getByRole("link",{name,exact:true});
  const stats=page.locator(".iteration-stats");
  const shot=async(id:string)=>{
    expect(errors).toEqual([]);
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(await page.locator(".iteration,.iteration-flow,.iteration-entry,.iteration-pick,.iteration-live")
      .evaluateAll(rows=>rows.filter(x=>x.scrollWidth>x.clientWidth+1).length)).toBe(0);
    if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/feedback-"+width+"-"+id+".png"});
  };
  return {button,link,stats,shot};
}

for(const width of [1440,390,320]) {
  test("traces a lost answer through two levels of review at "+width,async({page})=>{
    const {button,link,stats,shot}=await open(page,width);
    await expect(stats).toContainText("5 → 8",{timeout:65000});
    await expect(stats).toContainText("5 / 2");
    await expect(page.getByRole("img",{name:/First answer Correct 5, Wrong 7/})).toBeVisible();
    await shot("flow");
    await button("Losses 2").press("Enter");
    await expect(page.locator(".iteration-trials button")).toHaveCount(2);
    await button("Case 4 · Wrong").press("Enter");
    const panel=page.locator(".iteration-pick");
    await expect(panel).toContainText("Initially correct");
    await expect(panel).toContainText("Wrong · accepted");
    await panel.scrollIntoViewIfNeeded();
    await shot("lost");
    await link("Open project").click();
    await expect(page.locator(".iteration-live")).toContainText("margin = -2");
    await button("Review 1").click();
    await expect(page.getByText("Issue a timing review",{exact:true}).first()).toBeVisible();
    await expect(page.getByText(/Expected 2 min late/).last()).toBeVisible();
    await shot("receipt");
  });

  test("edits two pinned teams, checks the exact draft and replays twelve shipments at "+width,async({page})=>{
    const {button,link,stats,shot}=await open(page,width);
    await expect(stats).toContainText("5 → 8",{timeout:65000});
    await link("New version").click();
    await expect(button("Save draft")).toBeEnabled();
    await shot("teams");
    await page.getByLabel("Round limit").fill("9");
    await expect(button("Save draft")).toBeDisabled();
    await page.getByLabel("Round limit").fill("2");
    await page.getByLabel("Compare with").fill("-2");
    await page.getByLabel("Try an input").fill('{"margin":-3}');
    await expect(page.getByText("Selected route · revise")).toBeVisible();
    await button("JSON").click();
    const field=page.getByLabel("Feedback definition");
    const spec=JSON.parse(await field.inputValue());
    expect(spec.feedback).toMatchObject({rounds:2,accept:{field:"margin",op:"gte",value:-2},separate:true});
    await field.fill('{"n":false,"n":true}');
    await button("Apply definition").click();
    await expect(button("Save draft")).toBeDisabled();
    await field.fill(JSON.stringify(spec,null,2));
    await button("Apply definition").click();
    await button("Preview").click();
    await expect(page.getByText("2 rounds max")).toBeVisible();
    await shot("costs");
    await button("Save draft").click();
    await expect(page.getByText(/Simulate this draft/)).toBeVisible();
    await expect(button("Run 12 shipments")).toHaveCount(0);
    await button("Run evaluation").click();
    await button("Publish this version").click();
    await button("Confirm publication").click();
    await button("Run 12 shipments").click();
    await expect(stats).toContainText("5 → 7");
    await expect(stats).toContainText("3 / 1");
    await stats.scrollIntoViewIfNeeded();
    await shot("test");
  });
}

test("starts a new feedback system with no implicit team selection",async({page})=>{
  const {link,button,shot}=await open(page,390,"/systems?library=1");
  await link("Add feedback").click();
  await expect(button("Save draft")).toBeDisabled();
  await expect(page.getByText("Choose two published teams.")).toBeVisible();
  await shot("empty");
  await link("Delivery example").click();
  await expect(page.locator(".iteration-stats")).toContainText("5 → 8");
});
