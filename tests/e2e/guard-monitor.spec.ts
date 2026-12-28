import type {Reading} from "../../src/domain/cloud/metrics";
import {test,expect} from "@playwright/test";

test("counts a local workspace claim and MCP hold once and forgets them on opt out",async({page,baseURL})=>{
  test.skip(!process.env.FABRIC1_DISPOSABLE || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(baseURL??""),
    "Requires a disposable local Builder workspace with no provider configured.");
  test.setTimeout(155000);
  await page.addInitScript(()=>{localStorage.setItem("pipes.intros","off");localStorage.setItem("theme","dark");});
  await page.goto("/monitor?tab=service");
  const toggle=(name:string)=>page.getByRole("switch",{name,exact:true});
  const recording=toggle("Measure service calls"),guard=toggle("Count guarded dispatch");
  const save=page.getByRole("button",{name:"Save changes"});
  await expect(recording).toBeVisible({timeout:40000});
  if(await recording.isChecked()){
    await recording.click();
    await save.click();
    await expect(page.getByText("Monitoring stopped.",{exact:false})).toBeVisible();
  }
  await recording.click();
  await expect(guard).not.toBeChecked();
  if(process.env.FABRIC1_LEGACY_METRICS==="1"){
    await expect(guard).toBeDisabled();
    await expect(page.getByText("Update the data service before enabling dispatch measurements.")).toBeVisible();
    const result=await page.evaluate(async()=>{
      const ws=document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
      const headers={"Content-Type":"application/json","X-Fabric-Workspace":ws};
      const api="/api/cloud/metrics";
      const before=(await fetch(api,{headers}).then(r=>r.json())).data;
      const r=await fetch(api,{method:"PUT",headers,body:JSON.stringify({expected:before.epoch,
        policy:{...before.policy,enabled:true,guardPercent:10}})});
      const after=(await fetch(api,{headers}).then(r=>r.json())).data;
      return [before.guardSchema===undefined,r.status,after.epoch===before.epoch,after.policy.enabled];
    });
    expect(result).toEqual([true,409,true,false]);
    return;
  }
  await guard.click();
  await expect(toggle("Share dispatch counts")).toHaveCount(0);
  await page.getByLabel("Stop rate threshold",{exact:true}).click();
  await page.getByRole("menuitemradio",{name:"25%",exact:true}).click();
  await save.click();
  await expect(page.getByText("Monitoring enabled.",{exact:false})).toBeVisible();
  try{
    const changes=await page.evaluate(async()=>{
      const ws=document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
      const headers={"Content-Type":"application/json","X-Fabric-Workspace":ws};
      const prefix=crypto.randomUUID();
      async function post(path:string,input:unknown,auth?:string){
        const r=await fetch(path,{method:"POST",headers:{...headers,...(auth?{authorization:"Bearer "+auth}:{})},body:JSON.stringify(input)});
        const v=await r.json();
        if(!r.ok||v.ok===false||v.error||v.result?.isError)throw Error("Local request failed "+path+" "+r.status+" "+(v.error?.code??""));
        return v.data??v.result.structuredContent;
      }
      const cloud=(body:object)=>post("/api/cloud",body);
      const {id:version}=await cloud({action:"draft",plan:{
        name:"Local guard "+prefix,goal:"Check access before reading a record.",tasks:[
          {id:"read",title:"Read record",toolkit:"gmail",effect:"read",failureRate:0}
        ]
      }});
      const {id:report}=await cloud({action:"evaluate",version});
      await cloud({action:"review",version,report,decision:"publish"});
      const {id:project}=await cloud({action:"launch",version,key:prefix+"-run"});
      const command={op:"claim",taskId:"read",toolkits:["gmail"]};
      const local=await cloud({action:"command",command,project,key:prefix+"-local"});
      const token=await post("/api/settings/tokens",{name:"Guard monitoring test",capabilities:["runs:read","runs:write"]});
      try{
        const remote=(id:number)=>post("/api/mcp",{jsonrpc:"2.0",id,method:"tools/call",params:{
          name:"work_project",arguments:{project,key:prefix+"-api",...command}}},token.secret);
        const first=await remote(1);
        const again=await remote(2);
        return [local.change.type,first.change.type,again.replayed,Object.hasOwn(first,"guard")];
      }finally{
        await post("/api/settings/tokens/"+encodeURIComponent(token.id)+"/revoke",{});
        await cloud({action:"command",project,command:{op:"cancel",reason:"End test"},key:prefix+"-end"});
      }
    });
    expect(changes).toEqual(["connection_hold","connection_hold",true,false]);
    await expect.poll(()=>page.evaluate(async()=>{
      const ws=document.querySelector<HTMLElement>("[data-fabric-workspace]")!.dataset.fabricWorkspace!;
      const {data}=await fetch("/api/cloud/metrics",{headers:{"X-Fabric-Workspace":ws}}).then(r=>r.json());
      const rows:Reading[]=[data.current,...data.closed].filter(Boolean);
      const sum=(f:(v:Reading)=>number)=>rows.reduce((n,row)=>n+f(row),0);
      return [data.policy.guardPercent,sum(r=>r.guards?.claim?.commands??0),sum(r=>r.guards?.claim?.stopped??0),
        sum(r=>r.guards?.claim?.unverified??0),sum(r=>r.replays),sum(r=>r.mcp),JSON.stringify(rows).includes("gmail")];
    }),{timeout:18000}).toEqual([25,2,2,2,1,2,false]);
    await page.reload();
    await expect(guard).toBeChecked({timeout:30000});
    await expect(page.getByText("25% stop threshold")).toBeVisible();
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:920});
      await expect(page.getByRole("region",{name:"Guarded dispatch"})).toBeVisible();
      await expect.poll(()=>page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
      expect(await page.getByRole("group",{name:"Monitoring view"}).evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
      if(process.env.FABRIC1_SCREENSHOTS)await page.screenshot({path:process.env.FABRIC1_SCREENSHOTS+"/policy-"+width+".png"});
    }
  }finally{
    await recording.click();
    await save.click();
    await expect(page.getByText("Monitoring stopped.",{exact:false})).toBeVisible();
    await expect(page.getByRole("table",{name:"Service intervals"})).toHaveCount(0);
  }
});
