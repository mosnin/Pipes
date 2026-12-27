import { expect, test, type Page } from "@playwright/test";

async function openModel(page:Page, id:string, width:number) {
  page.setDefaultTimeout(14000);
  const errors:string[]=[];
  page.on("pageerror",(e) => errors.push(e.message));
  page.on("request",(req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
  await page.setViewportSize({width,height:width<600 ? 844:950});
  await page.addInitScript(() => localStorage.setItem("theme","dark"));
  await page.goto((process.env.FABRIC1_PREVIEW ?? "/preview") + "#/studio?example=" + id + "&view=scenarios");
  const ui=page.locator(".studio");
  await expect(ui).toHaveAttribute("data-ready","true",{timeout:50000});
  const button=(name:string) => ui.getByRole("button",{name,exact:true});
  const menu=async(label:string,name:string) => {
    await button(label).press("Enter");
    await page.getByRole("menuitemradio",{name,exact:true}).click();
    await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  };
  const shot=async(name:string) => {
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    if (process.env.FABRIC1_SCREENSHOTS) await page.screenshot({
      path:process.env.FABRIC1_SCREENSHOTS + "/scenarios-" + name + "-" + width + ".png",animations:"disabled"
    });
  };
  return { ui,button,shot,menu };
}


async function download(page:Page,click:()=>Promise<void>) {
  const transfer=page.waitForEvent("download");
  await click();
  const chunks:Buffer[]=[];
  for await (const chunk of await (await transfer).createReadStream()) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}
for (const width of [1440,390]) {
  test("reads the sample and replays a controller comparison at "+width,async({page})=>{
    test.setTimeout(145000);
    const {ui,button,shot}=await openModel(page,"regulated",width);
    await expect(ui.getByText("6 fired · 1 blocked · 0 unavailable")).toBeVisible();
    await expect(ui.getByText("7 of 7 met · 0 safety violations")).toBeVisible();
    await expect(ui.getByLabel("Trace time")).toHaveValue("90");
    await shot("limit");
    await button("Final state").click();
    await expect(ui.getByLabel("Trace time")).toHaveValue("1200");
    await ui.getByRole("button",{name:/^Half step ·/}).click();
    await expect(ui.getByLabel("Trace time")).toHaveValue("180");
    const transfer=await download(page,()=>ui.locator(".st-traces").getByRole("button",{name:"Evidence",exact:true}).click());
    expect(JSON.parse(transfer)).toMatchObject({format:"fabric1.evidence.v2",dt:.0125,protocol:{verification:null}});
    expect(transfer).not.toMatch(/cooling|power\.charge|armature|motor/i);
    await button("Compare designs").click();
    await expect(ui.getByText("3 reserved cases",{exact:true})).toBeVisible();
    await ui.getByText("3 reserved cases",{exact:true}).click();
    await expect(ui.getByLabel("Reserved value 3.2",{exact:true})).toHaveValue("0.665");
    await shot("cases");
    await button("Compare designs").click();
    await expect(ui.getByText("Passed reserved conditions",{exact:true})).toBeVisible({timeout:50000});
    await expect(ui.getByText(/Same event sequence/)).toBeVisible();
    await shot("compare");
    await button("Export evidence").click();
    const packet=await download(page,()=>ui.getByRole("button",{name:/Study · 15 runs/}).click());
    expect(JSON.parse(packet)).toMatchObject({format:"fabric1.evidence.v2",confirmed:true,selected:1,
      protocol:{verification:{sameSequence:true,ok:true,rules:4,maxShift:0}}});
    expect(packet).not.toMatch(/cooling|power\.charge|armature|motor/i);
    await shot("evidence");
  });

  test("creates a sensor, a delayed command and a mode setting at "+width,async({page})=>{
    test.setTimeout(120000);
    const {ui,button,shot,menu}=await openModel(page,"water",width);
    await expect(ui.getByText("3 fired · 0 blocked · 0 unavailable")).toBeVisible();
    await shot("pump");
    await button("New scenario").click();
    await ui.getByLabel("Scenario name",{exact:true}).fill("On demand");
    await button("Create scenario").click();
    await button("Add command").click();
    await expect(button("Event")).toBeFocused();
    await menu("Event","Reduce pumping · dispatch.throttle");
    await menu("Trigger","On a measurement");
    await menu("Observe","Depth · delivery.level");
    await ui.getByLabel("Threshold",{exact:true}).fill("23");
    await shot("sensor");
    await button("Save command").click();
    await button("Add command").click();
    await expect(button("Event")).toBeFocused();
    await menu("Event","Restore capacity · dispatch.boost");
    await menu("Trigger","After an event");
    await ui.getByLabel("Delay (hour)",{exact:true}).fill("2.5");
    await button("Save command").click();
    await button("Add setting").click();
    await menu("Active state","Reduced capacity");
    await menu("Parameter","Maximum rate · dispatch.limit");
    await ui.getByLabel("Value in this state",{exact:true}).fill("80");
    await button("Save setting").click();
    await expect(ui.getByText("State settings · 1")).toBeVisible();
    await shot("configure");
    await button("Run scenario").click();
    await expect(ui.getByText("2 fired · 0 blocked · 0 unavailable")).toBeVisible();
    const log=JSON.parse(await download(page,()=>button("Save log").click()));
    expect(log.events.attempts[1].time-log.events.attempts[0].time).toBeCloseTo(2.5);
    await button("JSON").click();
    await expect(ui.getByLabel("Scenario JSON")).toHaveValue(/"name": "On demand"/);
    await button("Remove scenario").click();
    await button("Confirm removal").click();
    await button("Trace").click();
    await expect(ui.getByText("3 fired · 0 blocked · 0 unavailable")).toBeVisible();
    await shot("restored");
  });
}

test("reproduces a physical and logical failure on a shared time axis",async({page})=>{
  const {ui,button,shot,menu}=await openModel(page,"drive",1300);
  await expect(ui.getByText(/4 of 7 met · 1 safety violation/)).toBeVisible();
  await shot("failure");
  await button("Interlocks").click();
  await button("Apply to draft").click();
  await button("Scenarios").click();
  await expect(ui.getByText(/7 of 7 met · 0 safety violations/)).toBeVisible();
  await expect(ui.getByRole("button",{name:/Peak current .*88\.24 A/})).toBeVisible();
  await menu("Scenario","Respond to the observed trip");
  await button("Compare designs").click();
  await button("Edit JSON").click();
  expect(JSON.parse(await ui.getByLabel("Experiment JSON",{exact:true}).inputValue()).exercise).toBe("reactive");
  await shot("retest");
});

for (const width of [1440,390]) {
  test("traces repeated trips, records and rechecks a standby experiment at "+width, async({page})=>{
    test.setTimeout(180000);
    const {ui,button,menu,shot}=await openModel(page,"standby",width);
    await menu("Scenario","Repeated trips and recovery");
    await expect(ui.getByText(/3 blocked · 0 unavailable/)).toBeVisible();
    await shot("recurring");
    await ui.getByRole("button",{name:/^Half step ·/}).click();
    await expect(ui.getByText(/3 blocked · 0 unavailable/)).toBeVisible();
    const transfer=await download(page,()=>ui.locator(".st-traces").getByRole("button",{name:"Evidence",exact:true}).click());
    expect(JSON.parse(transfer)).toMatchObject({sampledForcing:true,dt:.0125,protocol:{period:.025}});
    await menu("Scenario","Transfer on a measured trip");
    await button("Compare designs").click();
    await button("Compare designs").click();
    await button("Export evidence").click({timeout:50000});
    await button("Save system first").click();
    await button("Record experiment").click();
    await button("Recheck results").click({timeout:35000});
    await expect(ui.getByText(/Matched 7 cases and the recorded selection/)).toBeVisible({timeout:38000});
    await shot("record");
    await page.getByRole("link",{name:"View evidence in graph"}).click();
    await expect(page.getByRole("link",{name:"Open experiment"})).toBeVisible();
    await expect(page.getByText(/1 design cases? · 2 reserved/)).toBeVisible();
    await shot("work");
    await page.getByRole("button",{name:/Standby drivetrain.*evaluates/}).click();
    await expect(page.getByText(/2 distinct conditions in 2 reserved/)).toBeVisible();
    await shot("stats");
    await page.getByRole("button",{name:"Back one link"}).click();
    await page.getByRole("link",{name:"Open experiment"}).click();
    await button("Export evidence").click();
    await expect(button("Recheck results")).toBeVisible();
    await shot("history");
  });
}
