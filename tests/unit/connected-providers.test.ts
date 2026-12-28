// @vitest-environment node
import {resolve} from "node:path";
import {expect,it} from "vitest";
import {providerReader} from "@/lib/admetos/providers";
import manifest from "../../public/.well-known/admetos-app.json";

// Run against isolated stores and the actual Accounts and Connections handlers.
// No production credentials, outbound network, operator session or provider action.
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
    const before=structuredClone(manifest);
    before.auth.scopes=before.auth.scopes.filter(s=>s!=="connections:read");
    before.mcp.tools=before.mcp.tools.filter(t=>t.name!=="simulate_assembly");
    const app=await accounts.register(env,before);
    const one=await accounts.org(env,"thermal"),two=await accounts.org(env,"other");
    const org=one.id;
    const db=(await env.auth.$context).adapter;
    const install=(browser:typeof one.owner.browser)=>browser.post("/install",{app:manifest.id,organizationId:org});
    expect((await install(one.owner.browser)).status).toBe(303);
    const registered=await accounts.register(env,manifest);
    expect(registered.clientId===app.clientId).toBe(true);
    const state=async()=>{
      const installed=await grants.activeInstallation(db,org,manifest.id);
      const {effective,pending}=await grants.installedTools(installed,manifest.mcp.tools);
      return {scopes:installed.scopes,active:effective.map((t:{name:string})=>t.name),pending:pending.map((t:{tool:string})=>t.tool)};
    };
    expect((await state()).scopes).not.toContain("connections:read");
    expect((await state()).pending).toContain("simulate_assembly");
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
    await install(one.member.browser);
    expect((await state()).scopes).not.toContain("connections:read");
    expect((await install(one.owner.browser)).status).toBe(303);
    const current=await state();
    expect(current.scopes).toContain("connections:read");
    expect(current.scopes).not.toContain("connections:use");
    expect(current.active).toContain("simulate_assembly");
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
