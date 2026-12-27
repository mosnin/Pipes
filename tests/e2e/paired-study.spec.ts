import { test, expect } from "@playwright/test";

for (const width of [1440,390]) {
  test("compares both steps, inspects reverse current and exports a paired study at "+width,async({page})=>{
    test.setTimeout(190000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",req=>{if(new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url());});
    await page.setViewportSize({width,height:width===390 ? 844 : 1000});
    const ui=page.locator(".studio");
    const by=(name:string)=>ui.getByRole("button",{name,exact:true});
    async function shot(label:string) {
      expect(errors).toEqual([]);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      expect(await page.locator(".st-run-line").evaluateAll(elements=>elements.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent))).toEqual([]);
      if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/paired-"+label+"-"+width+".png",animations:"disabled"});
    }
    await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=regen&view=experiment",{waitUntil:"domcontentloaded",timeout:80000});
    await expect(ui).toHaveAttribute("data-ready","true",{timeout:65000});
    const pair=ui.getByLabel("Compare every candidate at both steps");
    await expect(pair).toBeChecked();
    await pair.uncheck();
    await by("Edit JSON").click();
    await expect(ui.getByLabel("Experiment JSON",{exact:true})).not.toHaveValue(/"paired"/);
    await by("Back to form").click();
    await ui.getByLabel("Compare every candidate at both steps").check();
    await shot("setup");
    await by("Compare designs").click();
    const head=ui.getByRole("heading",{name:"Two-step comparison"});
    await expect(head).toBeVisible({timeout:70000});
    await expect(ui.getByText("Passed reserved conditions",{exact:true})).toBeVisible();
    await head.scrollIntoViewIfNeeded();
    await shot("compare");
    await ui.getByText("Held out · 1 of 1 comparisons passed",{exact:true}).click();
    await by("Selection").click();
    await expect(ui.getByText("Held-out case 1",{exact:true})).toBeVisible();
    await by("Check a third step").click();
    const diagnostic=ui.getByRole("region",{name:"Third step diagnosis"});
    await expect(diagnostic).toContainText("Within tolerance at finer steps",{timeout:30000});
    await diagnostic.scrollIntoViewIfNeeded();
    await shot("held");
    await by("Close check").click();
    const fail=ui.getByRole("button",{name:/Baseline.*Check criteria/});
    await fail.click();
    const issue=ui.getByText("Pair failed on criteria.");
    await expect(issue).toBeVisible();
    await issue.scrollIntoViewIfNeeded();
    await expect(ui.getByText(/reverse current outside target/i).first()).toBeVisible();
    await shot("issue");
    await by("Export evidence").click();
    const file=page.waitForEvent("download");
    await ui.getByRole("button",{name:/Study · .* runs/}).click();
    const chunks:Buffer[]=[];
    for await (const c of await (await file).createReadStream()) chunks.push(c);
    const text=Buffer.concat(chunks).toString("utf8");
    expect(text).not.toMatch(/regen|armature|motor|limited|drive|shaft/i);
    const packet=JSON.parse(text);
    expect(packet).toMatchObject({format:"fabric1.evidence.v3",confirmed:true,selected:1,paired:{driftLimit:.01,eventLimit:.025,regressions:[],uncertain:[]}});
    expect(packet.cases).toHaveLength(8);
    if(width===1440) {
      await by("Save system first").click();
      await by("Record experiment").click();
      await expect(by("Create review system")).toBeVisible({timeout:65000});
      await by("Create review system").click();
      await expect(page.getByRole("region",{name:"Review evidence"})).toContainText("Confirmed",{timeout:60000});
      await shot("team");
    }
    expect(errors).toEqual([]);
  });
}
