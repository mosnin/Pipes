import {expect, test} from "@playwright/test";

for (const width of [1440, 390, 1024, 320]) test("searches and pages components in a repeated installation at "+width, async ({page}) => {
  test.setTimeout(210000);
  page.setDefaultTimeout(24000);
  await page.setViewportSize({width, height: width < 600 ? 830 : 960});
  await page.addInitScript(theme => localStorage.setItem("theme",theme),width===1024?"light":"dark");
  const errors:string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", r => { if(r.method()!=="GET" || new URL(r.url()).pathname.startsWith("/api/")) errors.push(r.method()); });
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/studio?example=regions&view=source");
  const source = page.getByLabel("System JSON",{exact:true});
  await expect(source).toBeVisible();
  const model = JSON.parse(await source.inputValue());
  const region = model.definitions.find((d:{id:string}) => d.id==="region");
  for (let i=1;i<=32;i++) region.parts.push({kind:"system",id:"spare"+i,name:"Reserve "+i,ref:"installed"});
  await source.fill(JSON.stringify(model));
  await button("Apply edits").click();
  await expect(source).toBeHidden();
  if (await button("All system views").isVisible()) {
    await button("All system views").click();
    await page.getByRole("menuitem",{name:/^Structure/}).click();
  } else {
    await button("Structure").click();
  }
  await button("Port checks").click();
  const panel = page.getByRole("region",{name:"Port checks"});
  const trigger = panel.getByRole("button",{name:"Component",exact:true});
  await expect(panel.locator(".ports-matrix")).toBeVisible();
  // Loading the placement table stylesheet must never widen this distinct matrix.
  const layout = await panel.evaluate(node => {
    const outer = node.getBoundingClientRect();
    const selectors = ".sx-split,.sx-main,.ports-matrix,.ports-locations,.ports-pair,.ports-siblings,.sx-guide";
    return [...node.querySelectorAll<HTMLElement>(selectors)].filter(el =>
      el.scrollWidth > el.clientWidth+2 || el.getBoundingClientRect().right > outer.right+2
    ).map(el=>el.className);
  });
  expect(layout).toEqual([]);
  const labels = await panel.locator(".ports-locations label,.ports-pair label").evaluateAll(elements =>
    elements.map(el => {
      const text = [...el.childNodes].find(n => n.nodeType===Node.TEXT_NODE && n.textContent?.trim());
      if (!text) return 0;
      const label = new Range();
      label.selectNodeContents(text);
      return [...label.getClientRects()].filter(r=>r.width>1).length;
    }));
  expect(labels).toEqual([1,1,1,1]);
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const filter = page.getByRole("searchbox",{name:"Filter options"});
  const options = page.getByRole("menuitemradio");
  await expect(filter).toBeVisible();
  await expect(options).toHaveCount(64);
  const before = await options.first().getAttribute("data-value");
  await page.getByRole("menuitem",{name:"Next",exact:true}).click();
  await expect(options).toHaveCount(64);
  await expect(options.first()).not.toHaveAttribute("data-value",before!);
  await page.getByRole("menuitem",{name:"Previous",exact:true}).click();
  await expect(options.first()).toHaveAttribute("data-value",before!);
  await filter.fill("not-an-installation");
  await expect(page.getByText("No matches",{exact:true})).toBeVisible();
  await expect(options).toHaveCount(0);
  await filter.fill("spare32");
  await expect(options).toHaveCount(4);
  const menu = page.getByRole("menu").filter({has:filter});
  const box = await menu.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width+1);
  expect(await menu.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
    path:process.env.FABRIC1_SCREENSHOTS+"/component-search-"+width+".png",animations:"disabled"
  });
  await filter.fill("NORTH.SPARE32");
  await expect(options).toHaveCount(1);
  await filter.press("ArrowDown");
  await expect(options.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute("data-value","north.spare32");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(filter).toHaveValue("");
  await expect(page.getByRole("menuitemradio",{checked:true})).toHaveAttribute("data-value","north.spare32");
  await filter.fill("east.spare");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveAttribute("data-value","north.spare32");
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  expect(errors).toEqual([]);
});
