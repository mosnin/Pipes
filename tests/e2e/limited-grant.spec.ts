import {expect,test} from "@playwright/test";
import {readFileSync} from "node:fs";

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
  await expect(access).toContainText("2 / 70");
  await capture("new");
  const [file]=await Promise.all([page.waitForEvent("download"),button("Export access plan").click()]);
  const plan=JSON.parse(readFileSync(await file.path(),"utf8"));
  expect(plan.mcpTools).toEqual(["evaluate_system","get_evaluation"]);
  const [reply]=await Promise.all([page.waitForResponse(r=>r.url().endsWith("/api/settings/tokens")&&r.request().method()==="POST"),
    button("Create token").click()]);
  const {data}=await reply.json();
  expect(!!data?.id).toBe(true);
  try{
    await button("Hide token").click();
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
    await button("Review "+name).click();
    await page.getByText("Inspect tool access when active").click();
    await expect(access).toContainText("2 / 70");
    await expect(access).toContainText("Excluded");
    await capture("review");
    expect(errors).toEqual([]);
  }finally{
    await page.evaluate(id=>fetch("/api/settings/tokens/"+encodeURIComponent(id)+"/revoke",{method:"POST"}).then(r=>r.ok),data.id);
  }
});