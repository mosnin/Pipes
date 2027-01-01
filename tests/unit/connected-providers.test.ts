// @vitest-environment node
import {resolve} from "node:path";
import {expect,it} from "vitest";
import {providerReader} from "@/lib/admetos/providers";
import manifest from "../../public/.well-known/admetos-app.json";
import reference from "@/domain/product/contracts/pipes-2026-12-22.json";

// Run against isolated stores and the actual Accounts and Connections handlers.
// The operator, workspaces and grants exist only in the local Accounts fixture.
const directory=process.env.ADMETOS_ACCOUNTS_DIR;
it.runIf(!!directory)("rehearses a scope and tool upgrade through Accounts and checks the Connections product grant",async()=>{
  const load=(entry:string)=>import(/* @vite-ignore */resolve(directory!,entry));
  const [accounts,grants,connections,{createApp}]=await Promise.all([
    load("test/helpers.ts"),load("src/installations.ts"),
    load("../connections/test/harness.ts"),load("../connections/src/app.ts")
  ]);
  const env=await accounts.setup();
  const h=connections.harness();
  try{
    const before=reference.mcp.tools.map(t=>t.name).sort();
    const after=manifest.mcp.tools.map(t=>t.name).sort();
    const additions=after.filter(t=>!before.includes(t));
    expect(before).toHaveLength(41);
    expect(after).toEqual([...before,...additions].sort());
    expect(additions).toContain("inspect_assembly");
    expect(additions).toContain("simulate_assembly");
    const app=await accounts.register(env,reference);
    const one=await accounts.org(env,"thermal"),two=await accounts.org(env,"other");
    const org=one.id;
    const db=(await env.auth.$context).adapter;
    const install=(browser:typeof one.owner.browser)=>browser.post("/install",{app:manifest.id,organizationId:org});
    expect((await install(one.owner.browser)).status).toBe(303);
    const firstInstall=await grants.activeInstallation(db,org,manifest.id);
    expect(firstInstall.tools.map((t:{name:string})=>t.name).sort()).toEqual(before);
    // Use the real local operator review and update. Keep the original client.
    const registered=await accounts.registerThroughPage(env,manifest);
    expect(registered.clientId===app.clientId && !registered.clientSecret).toBe(true);
    const state=async()=>{
      const installed=await grants.activeInstallation(db,org,manifest.id);
      expect(installed.id===firstInstall.id).toBe(true);
      const declared=await grants.findApp(db,manifest.id);
      expect(declared.mcpTools).toEqual(manifest.mcp.tools);
      const {effective,pending,digest}=await grants.installedTools(installed,declared.mcpTools);
      return {scopes:installed.scopes,digest,active:effective.map((t:{name:string})=>t.name).sort(),
        pending:pending.map((t:{tool:string})=>t.tool).sort()};
    };
    const waiting=await state();
    expect(waiting.scopes).not.toContain("connections:read");
    expect(waiting.active).toEqual(before);
    expect(waiting.pending).toEqual(additions);
    const verifier=await accounts.verifier(env,"urn:admetos:connections");
    const denied=async()=>{throw Error("Person and agent tokens are out of scope.");};
    const target="https://connections.example.com";
    const service=createApp({core:h.core,verify:(t:string)=>verifier.verifyAccessToken(t),verifyPerson:denied,verifyAgent:denied,manifest:{},publicUrl:target});
    const status:number[]=[];
    const requested:string[]=[];
    const fetch:typeof globalThis.fetch=async(item,init)=>{
      const url=new URL(item instanceof Request?item.url:String(item));
      requested.push(url.pathname);
      const handler=url.origin===accounts.ISSUER&&url.pathname==="/oauth2/token"?env.app:
        url.origin===target&&url.pathname==="/v1/toolkits"&&!url.search?service:null;
      if(!handler)throw Error("Unexpected route.");
      const response=await handler.request(url.href,init);
      status.push(response.status);
      return response;
    };
    const read=providerReader({
      NODE_ENV:"production",ADMETOS_ISSUER:accounts.ISSUER,ADMETOS_CONNECTIONS_URL:target,
      ADMETOS_CLIENT_ID:app.clientId,ADMETOS_CLIENT_SECRET:app.clientSecret
    },{orgOfWorkspace:async(w)=>w==="first"?org:two.id,now:Date.now,fetch});
    const inspect=(workspace="first")=>read(workspace,{version:"synthetic",tools:["gmail","slack"]});
    expect((await inspect()).usable).toEqual([]);
    expect(requested).toEqual(["/oauth2/token"]);
    expect(status[0]).toBeGreaterThanOrEqual(400);
    // A review only covers the displayed tool declarations. It must never
    // silently widen scopes, grant provider use or replace workspace consent.
    const page=await (await one.owner.browser.fetch("/orgs/thermal")).text();
    const digest=/name="digest" value="([^"]+)"/.exec(page)?.[1];
    expect(digest).toBe(waiting.digest);
    const approve=(browser:typeof one.owner.browser,value:string)=>
      browser.post("/orgs/thermal/apps/approve-tools",{app:manifest.id,digest:value});
    expect((await approve(one.owner.browser,"sha256:"+"0".repeat(64))).status).toBe(409);
    expect((await approve(one.member.browser,waiting.digest)).status).toBe(403);
    expect(await state()).toEqual(waiting);
    expect((await approve(one.owner.browser,waiting.digest)).status).toBe(303);
    const accepted=await state();
    expect(accepted.active).toEqual(after);
    expect(accepted.pending).toEqual([]);
    expect(accepted.scopes).toEqual(waiting.scopes);
    const acceptedCount=env.sqlite.prepare(
      'select count(*) as n from "auditLog" where "action"=? and "organizationId"=?'
    ).get("installation.tools_approved",org);
    expect(acceptedCount.n).toBe(1);
    expect(await inspect()).toMatchObject({result:"unknown",block:"denied",usable:[]});
    expect(requested).toEqual(["/oauth2/token","/oauth2/token"]);
    await install(one.member.browser);
    expect((await state()).scopes).not.toContain("connections:read");
    expect((await install(one.owner.browser)).status).toBe(303);
    const current=await state();
    expect(current.scopes).toContain("connections:read");
    expect(current.scopes).not.toContain("connections:use");
    expect(current.active).toEqual(after);
    expect(current.pending).toEqual([]);
    expect(await inspect(),JSON.stringify(status)).toMatchObject({result:"checked",usable:[]});
    const who={user:one.owner.id,role:"admin",orgId:org};
    const id=await h.connected("gmail","org",who);
    const personal=await h.connected("slack","person",who);
    const change=async(id:string,method:string)=>{
      const reply=await h.call(method,"/v1/manage/connections/"+id+"/grants/app:pipes",connections.manageToken(who));
      expect(reply.status).toBeGreaterThanOrEqual(200);
      expect(reply.status).toBeLessThan(300);
    };
    expect((await inspect()).usable).toEqual([]);
    await change(id,"PUT");
    await change(personal,"PUT");
    expect((await inspect()).usable).toEqual(["gmail"]);
    expect((await inspect("second")).usable).toEqual([]);
    await change(id,"DELETE");
    expect((await inspect()).usable).toEqual([]);
    await change(id,"PUT");
    expect((await inspect()).usable).toEqual(["gmail"]);
    await grants.uninstall(db,{orgId:org,appId:manifest.id,by:one.owner.id});
    const n=requested.length;
    expect(await inspect()).toMatchObject({result:"unknown",block:"denied",usable:[]});
    expect(requested.slice(n)).toEqual(["/oauth2/token"]);
    expect(status.at(-1)).toBeGreaterThanOrEqual(400);
    await install(one.member.browser);
    expect(await inspect()).toMatchObject({result:"unknown",block:"denied",usable:[]});
    await change(id,"DELETE");
    expect((await install(one.owner.browser)).status).toBe(303);
    expect(await inspect()).toMatchObject({result:"checked",usable:[]});
    await change(id,"PUT");
    expect((await inspect()).usable).toEqual(["gmail"]);
    expect(requested.every(p=>p==="/oauth2/token"||p==="/v1/toolkits")).toBe(true);
  }finally{env.sqlite.close();h.raw.close();}
},90000);
