// @vitest-environment node
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from "jose";
import {expect,it,vi} from "vitest";
import {DELETE,GET,POST} from "@/app/api/mcp/route";
import {AGENT_REVOKED} from "@/lib/admetos/inbound";
import * as server from "@/lib/admetos/server";
import {mockAdmetosStore} from "@/lib/admetos/store";
import {createMockRepositories} from "@/lib/repositories/mock";
import {assignmentBook} from "@/lib/skills/assignments";
import {toolDescriptors} from "@/lib/mcp/tools";
import profiles from "@/lib/mcp/profiles.json";
import manifest from "../../public/.well-known/admetos-app.json";
import {assignment} from "../../integrations/fabric1/assignment.mjs";
import {importBundled} from "./stubs/bundle-contracts";

const platform=process.env.ADMETOS_PLATFORM_DIR;

// Exercise the actual gateway, its policy checks, Fabric1 MCP handlers and
// distributed client. Identity, DNS and networking stay in this process.
it.skipIf(!platform)("rechecks a revoked Admetos agent even with a verified assignment and warm example",async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),"fabric1-agent-"));
  try{
    const load=(name:string)=>importBundled(path.join(platform!,"apps/mcp/src",name+".ts"),path.join(dir,name+".mjs"));
    const {createGateway}=await load("gateway");
    const {memoryPolicy}=await load("policy");
    const issuer="https://accounts.admetos.org",origin="https://mcp.admetos.org";
    const owner={id:"org_regional",name:"Regional lab",slug:"regional",role:"owner" as const,membershipVersion:1};
    const store=mockAdmetosStore();
    const login=await store.signIn({issuer,org:owner,subject:"usr_engineer1",email:"reviewer@example.test",
      emailVerified:true,name:"Planner",sid:"regional",expiresAt:Date.now()+600000});
    if(!login.ok)throw Error(login.reason);
    await createMockRepositories().entitlements.upsertPlanState({workspaceId:login.workspaceId,plan:"Builder",status:"active"});
    const agent={id:"agt_loadreview",name:"Capacity reviewer"};
    const org={...owner,role:"agent"},sub="agent:"+agent.id,scope="org:read context:read";
    const pair=await generateKeyPair("ES256");
    const jwks=createLocalJWKSet({keys:[{...await exportJWK(pair.publicKey),kid:"local",alg:"ES256",use:"sig"}]});
    vi.spyOn(server,"admetosRuntime").mockResolvedValue({status:"ready",value:{config:{issuer},jwks,store}} as never);
    const token=await new SignJWT({org,agent,sub,scope,app:"govern",client_id:"local-fixture",jti:"jti_agent001"})
      .setProtectedHeader({typ:"at+jwt",alg:"ES256",kid:"local"}).setIssuedAt().setExpirationTime("5m")
      .setAudience("urn:admetos:app:pipes").setIssuer(issuer).sign(pair.privateKey);
    const mcp=manifest.mcp.url;
    const upstream:number[]=[];
    const net:typeof fetch=async(input,init)=>{
      const req=new Request(input,init);
      expect(req.url).toBe(mcp);
      expect(req.headers.get("authorization")==="Bearer "+token).toBe(true);
      const out=await (req.method==="GET"?GET():req.method==="DELETE"?DELETE():POST(req));
      upstream.push(out.status);
      return out;
    };
    const gateway=createGateway({
      origin,issuer,verify:async()=>({kind:"agent",sub,org,scope}),
      accounts:{
        catalog:async()=>[{id:"pipes",name:"Fabric1",mcp,scopes:scope.split(" "),tools:manifest.mcp.tools}],
        exchange:async()=>({access_token:token,scope,expires_in:300})
      },
      policy:memoryPolicy({}),fetch:net,resolve:async()=>["93.184.216.34"],
      connect:(url:URL,init:RequestInit)=>net(url.toString(),init)
    });
    const assignments=assignmentBook();
    const job=assignment(assignments,{mode:"read",skills:["trace-shared-loads","select-measurements","compare-pool-limits"]});
    const {client}=await import(/* @vite-ignore */ path.resolve("integrations/fabric1/client.mjs"));
    const frames:string[]=[];
    const review=client({profiles,assignments,descriptors:toolDescriptors(),tools:manifest.mcp.tools},
      {FABRIC_MCP_URL:origin+"/regional",FABRIC_TOKEN:"managed-fixture-token"},
      (input:URL,init:RequestInit)=>{
        frames.push(JSON.parse(String(init.body)).params.name);
        return gateway.fetch(new Request(input,init));
      },job);
    expect(await review.verify()).toMatchObject({status:"matched",matched:1,requests:1,scope:"client_filter"});
    await expect(review.call("save_assembly",{})).rejects.toThrow("outside_profile");
    const selectors=[{id:"shift",definition:"yard",count:24,states:["day","day","night","night","night","night"]},
      ...[1,2,3,4].map(i=>({id:"district"+i,definition:"yard",under:"zone"+i,count:6,states:["low","high","high","low","low","high"]}))];
    const probe={definition:"yard",count:24,path:"east.load",cost:3,tolerance:2};
    const request={selectors,trace:"held",panel:{probes:[probe]}};
    const include=[{show:"diagnosis"},{show:"loads",slot:0},{show:"panel",limit:4},{show:"panel_proof"}];
    const input={source:"region",view:"structure",structure:{scale:{request,include}}};
    const result=await review.call("inspect_assembly",input);
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({external_action_authorized:false,
      trace:{pairs:"17850625",panel:"optimal"},included:[{total:48},{total:6},{cost:12,total:4},{nodes:145}]});
    expect(frames).toEqual(["admetos_describe","admetos_call"]);
    expect(JSON.stringify(result)).not.toContain(token);

    const stopped=await store.applyMemberEvent({issuer,orgId:org.id,eventId:"evt_revoke001",type:AGENT_REVOKED,
      change:{kind:"agent_stopped",agentId:agent.id,block:"revoked",at:Date.now()}});
    expect(stopped.outcome).toBe("applied");
    expect(await store.agentWorkspace(org.id,agent.id)).toMatchObject({ok:false,reason:"agent_blocked"});
    upstream.length=0;
    const held=await review.call("inspect_assembly",input);
    expect(held.isError).toBe(true);
    // A stopped agent fails bearer authentication before tool dispatch.
    // A gateway can re-exchange a token, but no retry may get a result.
    expect(upstream.length).toBeGreaterThan(0);
    expect(new Set(upstream)).toEqual(new Set([401]));
    expect(JSON.stringify(held)).not.toContain("17850625");
    expect(frames.filter(name=>name==="admetos_call")).toHaveLength(2);
  }finally{
    vi.restoreAllMocks();
    rmSync(dir,{recursive:true,force:true});
  }
},60000);
