import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test("turns an unresolved experiment into independent review work at " + width, async ({page}) => {
    test.setTimeout(165000);
    page.setDefaultTimeout(24000);
    const errors:string[]=[];
    page.on("pageerror", err => errors.push(err.message));
    page.on("request", req => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
    await page.setViewportSize({width,height:width === 390 ? 844:950});
    await page.addInitScript(() => localStorage.setItem("theme","dark"));
    const by=(name:string)=>page.getByRole("button",{name,exact:true});
    const shot=async(name:string) => {
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
      expect(errors).toEqual([]);
      if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
        path:process.env.FABRIC1_SCREENSHOTS + "/review-" + name + "-" + width + ".png",animations:"disabled"
      });
    };
    await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/studio?example=drive&view=experiment", {waitUntil:"domcontentloaded",timeout:90000});
    await expect(page.locator(".studio")).toHaveAttribute("data-ready","true",{timeout:70000});
    await by("Compare designs").click();
    await expect(page.getByText("Unresolved conditions",{exact:true})).toBeVisible({timeout:45000});
    await by("Export evidence").click();
    await by("Save system first").click();
    await by("Record experiment").click();
    await by("Create review system").scrollIntoViewIfNeeded({timeout:45000});
    await shot("evidence");
    await by("Create review system").click();
    const origin=page.getByRole("region",{name:"Review evidence"});
    await expect(origin).toContainText("On hold",{timeout:35000});
    await expect(origin).toContainText("Unconfirmed");
    await expect(page.getByRole("heading",{name:/Investigate failed checks/})).toBeVisible();
    await expect(by("Start project")).toHaveCount(0);
    const viewport = page.locator(".plan-viewport");
    await expect(viewport).toBeVisible();
    await expect.poll(() => viewport.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await shot("draft");
    await origin.getByText("Review scope and evidence").click();
    await expect(origin).toContainText(/Evidence digest [0-9a-f]{64}/);
    await shot("scope");
    await by("Run evaluation").click();
    await by("Publish this version").click();
    await by("Confirm publication").click();
    await by("Start project").click();
    await by("Simulate team").click();
    await expect(by("Approve")).toBeVisible();
    await expect(origin).toContainText("On hold");
    await shot("decision");
    await page.getByLabel("Decision notes",{exact:true}).fill("Record the failed conditions and keep the change on hold.");
    await by("Approve").click();
    await expect(by("Approve")).toHaveCount(0);
    await expect(origin).toContainText("On hold");
    await origin.getByRole("link",{name:"View links"}).click();
    await expect(page.getByRole("button",{name:/Investigate failed checks.*reviews/})).toBeVisible();
    await shot("links");
    await page.getByRole("link",{name:"Open experiment"}).click();
    await expect(page.getByText("Unresolved conditions",{exact:true})).toBeVisible();
    expect(errors).toEqual([]);
  });
}
