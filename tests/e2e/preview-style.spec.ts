import {expect,test} from "@playwright/test";

for(const failure of ["503","disconnect"])test("recovers layout once at phone width after "+failure,async({page})=>{
  const misses=new Set<string>(),retries=new Map<string,number>();
  await page.setViewportSize({width:390,height:844});
  await page.route("**/_next/static/chunks/*.css*",async route=>{
    const u=new URL(route.request().url());
    if(u.searchParams.has("retry"))retries.set(u.pathname,(retries.get(u.pathname)??0)+1);
    else if(!misses.size){
      const response=await route.fetch();
      if(!response.ok())return route.fulfill({response});
      // Select the common design tokens, independent of hashed asset names.
      const css=await response.text();
      if(css.includes("--text-primary:")&&css.length>60000){
        misses.add(u.pathname);
        if(failure==="disconnect")return route.abort();
        return route.fulfill({status:503,contentType:"text/css",body:""});
      }
      return route.fulfill({response});
    }
    await route.continue();
  });
  await page.goto((process.env.FABRIC1_PREVIEW??"/preview")+"#/settings?view=fleet",{waitUntil:"domcontentloaded",timeout:85000});
  await expect(page.locator(".fr-board")).toHaveAttribute("aria-busy","false");
  expect(misses.size).toBe(1);
  await expect.poll(()=>page.evaluate(()=>[document.documentElement.scrollWidth,
    getComputedStyle(document.body).fontFamily.toLowerCase().includes("inter"),
    getComputedStyle(document.documentElement).getPropertyValue("--text-primary").trim().length>0
  ])).toEqual([390,true,true]);
  expect([...retries]).toEqual([[[...misses][0],1]]);
});
