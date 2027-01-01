import {expect,test} from "@playwright/test";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";

for (const width of [1440,390]) test("issues just the selected MCP tools and shows them on review at "+width,async({page,baseURL})=>{
  test.skip(!process.env.FABRIC1_DISPOSABLE||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL??""),"Disposable local workspace only.");
  test.setTimeout(185000);
  page.setDefaultTimeout(32000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.name));
  await page.setViewportSize({width,height:width===390?844:964});
  await page.addInitScript(()=>{localStorage.setItem("pipes.intros","off");localStorage.setItem("theme","dark");});
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const access=page.getByRole("region",{name:"Tool access"});
  const name="Evaluation "+width+" "+Date.now().toString().slice(-6);
  const capture=async(label:string)=>{
    await expect(button("Hide token")).toHaveCount(0);
    expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
    if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/access-"+label+"-"+width+".png"});
  };
  await page.goto("/settings/tokens",{timeout:110000});
  await expect(button("New token").or(button("Create token"))).toBeVisible({timeout:70000});
  if(await button("New token").count())await button("New token").click();
  await page.getByPlaceholder("Token name").fill(name);
  await button("System designer").click();
  await button("Evaluations only").click();
  await button("Build from skills").click();
  const panel=page.getByRole("region",{name:"Skill assignment"});
  await panel.getByLabel("Find a skill").fill("evaluate without launch");
  await panel.getByRole("checkbox",{name:"Evaluate without launch"}).click();
  await button("Use exact tools").click();
  await expect(access).toContainText("1 / 73");
  await button("All steps").click();
  await button("Use exact tools").click();
  const [pinFile]=await Promise.all([page.waitForEvent("download"),button("Export assignment").click()]);
  const pin=JSON.parse(readFileSync(await pinFile.path(),"utf8"));
  expect(pin.mcpTools).toEqual(["evaluate_system","get_evaluation"]);
  await button("Hide assignment").click();
  await expect(access).toContainText("2 / 73");
  await capture("new");
  const [file]=await Promise.all([page.waitForEvent("download"),button("Export access plan").click()]);
  const plan=JSON.parse(readFileSync(await file.path(),"utf8"));
  expect(plan.mcpTools).toEqual(["evaluate_system","get_evaluation"]);
  // Lose the first list refresh after issuing the phone grant. The client
  // must repeat only the read and recover the authoritative row.
  let posts=0,refreshes=0;
  if(width===390)await page.route("**/api/settings/tokens",async route=>{
    if(route.request().method()==="POST")++posts;
    else if(posts&&route.request().method()==="GET"&&++refreshes===1){
      return route.fulfill({status:503,json:{ok:false,code:"service_error"}});
    }
    await route.continue();
  });
  const [reply]=await Promise.all([page.waitForResponse(r=>r.url().endsWith("/api/settings/tokens")&&r.request().method()==="POST"),
    button("Create token").click()]);
  const {data}=await reply.json();
  expect(!!data?.id).toBe(true);
  try{
    await button("Hide token").click();
    const probe=spawnSync(process.execPath,["tests/support/grant-probe.mjs"],{
      input:JSON.stringify({baseURL,secret:data.secret,assignment:pin}),encoding:"utf8",timeout:34000,
      env:{NODE_ENV:"test",FABRIC1_DISPOSABLE:"1"}
    });
    expect(probe.status).toBe(0);
    const check=JSON.parse(probe.stdout);
    expect(check).toMatchObject({status:"matched",required:2,matched:2,extra:0,scope:"direct_listing"});
    const actual=await page.evaluate(async token=>{
      const headers={authorization:"Bearer "+token,"Content-Type":"application/json"};
      const call=async(method:string,params:object={})=>{
        const r=await fetch("/api/mcp",{method:"POST",headers,body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});
        return (await r.json()).result;
      };
      const {tools}=await call("tools/list");
      const deny=await call("tools/call",{name:"draft_system",arguments:{name:"No",goal:"Check",steps:"Read -> Work"}});
      const status=(await fetch("/api/protocol/systems",{headers})).status;
      return {tools:tools.map((t:{name:string})=>t.name),bytes:new TextEncoder().encode(JSON.stringify(tools)).length,denied:deny.isError,status};
    },data.secret as string);
    expect(actual).toEqual({tools:plan.listed,bytes:plan.descriptorBytes,denied:true,status:403});
    await page.getByLabel("Filter tokens").fill(name);
    if(width===390){
      expect(posts).toBe(1);
      expect(refreshes).toBeGreaterThanOrEqual(2);
    }
    await button("Review "+name).click();
    await page.getByText("Inspect tool access when active").click();
    await expect(access).toContainText("2 / 73");
    await expect(access).toContainText("Excluded");
    await access.getByRole("button",{name:"Build from skills"}).click();
    const review=access.getByRole("region",{name:"Skill assignment"});
    await review.getByLabel("Find a skill").fill("evaluate without launch");
    await review.getByRole("checkbox",{name:"Evaluate without launch"}).click();
    await review.getByRole("button",{name:"All steps"}).click();
    await expect(review).toContainText("Matches the selected MCP grant.");
    await review.locator(".as-check summary").click();
    await review.getByLabel("Assignment report").setInputFiles({name:"check.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(check))});
    await expect(review).toContainText("Definitions match");
    await review.getByText("No other tools listed.").scrollIntoViewIfNeeded();
    await capture("review");
    expect(errors).toEqual([]);
  }finally{
    const revoked=await page.evaluate(id=>fetch("/api/settings/tokens/"+encodeURIComponent(id)+"/revoke",{method:"POST"}).then(r=>r.ok),data.id);
    expect(revoked).toBe(true);
    const denied=await fetch(baseURL+"/api/mcp",{method:"POST",headers:{"Content-Type":"application/json",authorization:"Bearer "+data.secret},
      redirect:"error",body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/list",params:{}})});
    expect([401,403]).toContain(denied.status);
  }
});