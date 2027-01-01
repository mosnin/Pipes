import {expect,test} from "@playwright/test";
import {readFile} from "node:fs/promises";

test("rechecks the saved parents and a reviewed decision in a signed workspace",async({page,baseURL})=>{
  test.skip(!process.env.FABRIC1_DISPOSABLE||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL??""),"Uses an isolated workspace.");
  test.setTimeout(132000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.name));
  await page.addInitScript(()=>{localStorage.setItem("pipes.intros","off");});
  const view=page.locator(".rv");
  const button=(name:string)=>view.getByRole("button",{name,exact:true});
  const start="/studio?example=research&view=review&case=teams";
  const first=page.waitForRequest(r=>r.method()==="GET"&&new URL(r.url()).pathname==="/api/studio");
  await page.goto(start);
  await expect(view.locator(".rv-bars")).toBeVisible({timeout:44000});
  const workspace=(await first).headers()["x-fabric-workspace"];
  const download=page.waitForEvent("download");
  await button("Export review").click();
  const file=JSON.parse(await readFile(await (await download).path(),"utf8"));
  await button("Decision").click();
  await expect(button("Save merge")).toBeDisabled();
  const [base,left,right,target,expected]=await view.locator(".rv-ids code").allTextContents();
  const post=(value:unknown)=>page.evaluate(async({workspace,value})=>{
    const response=await fetch("/api/studio",{method:"POST",headers:{"Content-Type":"application/json",
      ...(workspace?{"X-Fabric-Workspace":workspace}:{})},body:JSON.stringify(value)});
    const {data}=await response.json();
    return {status:response.status,id:data?.id,replayed:data?.replayed,matched:data?.historyMatched,
      private:response.headers.get("cache-control")?.includes("no-store")};
  },{workspace,value});
  for(const [i,id] of [base,left,right].entries()){
    expect(await post({book:file.books[i],...(i?{parent:base}:{})})).toMatchObject({status:200,id,private:true});
  }
  const merge={base,left,right,stamp:file.stamp,picks:file.picks,expected};
  expect((await post({merge})).status).toBe(400);
  expect((await post({merge:{...merge,acknowledge:true,stamp:"fm_"+"2".repeat(64)}})).status).toBe(409);
  expect((await post({merge:{...merge,acknowledge:true,expected:"fr_"+"2".repeat(64)}})).status).toBe(400);
  await page.reload();
  await expect(view.locator(".rv-bars")).toBeVisible({timeout:44000});
  await button("Save draft").click();
  await view.getByLabel("Acknowledge review findings").check();
  const save=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/api/studio");
  await button("Save merge").click();
  const receipt=await save;
  expect(receipt.status()).toBe(200);
  expect(receipt.headers()["cache-control"]).toContain("no-store");
  expect((await receipt.json()).data).toMatchObject({
    id:target,parent:base,historyMatched:true,merge:{left,right,expected,stamp:file.stamp}
  });
  await button("Open saved version").click();
  await page.getByRole("button",{name:/Choose system,/}).click();
  await page.getByRole("link",{name:"Review merge"}).click();
  await expect(view.locator(".rv-bars")).toBeVisible();
  await page.reload();
  await expect(view.locator(".rv-bars")).toBeVisible({timeout:44000});
  await button("Decision").click();
  await expect(view.locator(".rv-ids code")).toHaveText([base,left,right,target,expected]);
  await expect(button("Save merge")).toBeDisabled();
  expect(await post({merge:{...merge,acknowledge:true}})).toMatchObject({
    status:200,id:target,replayed:true,matched:true,private:true
  });
  expect(errors).toEqual([]);
});
