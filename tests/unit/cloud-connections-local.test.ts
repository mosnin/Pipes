// @vitest-environment node
import {decisionOf} from "@/domain/cloud/providers/guard-metrics";
import {createServer} from "node:http";
import {expect,it} from "vitest";
import {providerReader} from "@/lib/admetos/providers";
import {convexAdmetosStore} from "@/lib/admetos/store";
import {catalog} from "@/domain/cloud/catalog";
import {projects} from "@/domain/cloud/projects";
import {queue} from "@/domain/cloud/overview";
import {createRunService} from "@/domain/runs/service";
import {localProvider} from "../support/convex-world";

it.skipIf(process.env.FABRIC1_LOAD!=="local")("commits fresh service checks for two organizations through a disposable Convex deployment",async()=>{
  const {repos}=await localProvider();
  const store=convexAdmetosStore();
  const runs=createRunService(repos);
  const tenant=async()=>{
    const subject=crypto.randomUUID().replaceAll("-","");
    const org="org_"+subject;
    const email=subject+"@example.test";
    const login=await store.signIn({issuer:"https://accounts.example.test",subject,email,emailVerified:true,
      name:"Synthetic operator",sid:"s"+subject,org:{id:org,slug:"org-"+subject,name:"Load test",role:"owner"},
      expiresAt:Date.now()+90_000});
    if(!login.ok)throw new Error("Fixture login failed");
    const user=await repos.users.provision({externalId:login.externalId,email,name:"Synthetic operator",workspaceId:login.workspaceId});
    expect(await store.orgOfWorkspace(user.workspaceId)).toBe(org);
    return {ctx:{...user,plan:"Builder" as const},org,session:login.sessionId};
  };
  const [a,b]=await Promise.all([tenant(),tenant()]);
  const allowed=new Set([a.org]);
  const tokens=new Map<string,string>();
  const reads:string[]=[];
  const http=createServer(async(req,res)=>{
    res.setHeader("content-type","application/json");
    if(req.method==="POST"&&req.url==="/oauth2/token"){
      let body="";
      for await(const chunk of req)body+=chunk;
      const fields=new URLSearchParams(body);
      const org=fields.get("org");
      if(org&&[a.org,b.org].includes(org)&&fields.get("scope")==="connections:read"&&fields.get("resource")==="urn:admetos:connections"){
        const token=crypto.randomUUID();tokens.set(token,org);
        res.end(JSON.stringify({access_token:token,expires_in:300}));return;
      }
    }else if(req.method==="GET"&&req.url==="/v1/toolkits"){
      const org=tokens.get(req.headers.authorization?.slice(7)??"");
      if(org){
        reads.push(org);
        res.end(JSON.stringify({toolkits:[{kind:"connect",slug:"slack",usable:allowed.has(org)}]}));return;
      }
    }
    res.writeHead(403);res.end("{}");
  });
  await new Promise<void>((resolve,reject)=>http.once("error",reject).listen(0,"127.0.0.1",resolve));
  try{
    const address=http.address();
    if(!address||typeof address==="string")throw new Error("Missing loopback port");
    const origin="http://127.0.0.1:"+address.port;
    const runtime={repos,runs,now:Date.now,readProviders:providerReader({
      ADMETOS_ISSUER:origin,ADMETOS_CONNECTIONS_URL:origin,ADMETOS_CLIENT_ID:"pipes",ADMETOS_CLIENT_SECRET:"synthetic"
    },{orgOfWorkspace:key=>store.orgOfWorkspace(key),now:Date.now,fetch})};
    const versions=catalog(runtime),jobs=projects(runtime);
    const setup=async({ctx}:typeof a)=>{
      const v=await versions.draft(ctx,{plan:{name:"Two tenants",goal:"Operate isolated queues",tasks:[
        {id:"approve",kind:"approval",title:"Permit test",failureRate:0,costMicros:0},
        {id:"publish",title:"Request an acknowledgement",needs:["approve"],effect:"external",role:"Publisher",toolkit:"slack",failureRate:0}
      ]}});
      const report=await versions.evaluateVersion(ctx,v.id);
      await versions.review(ctx,v.id,"publish",report.id);
      const {id}=await jobs.start(ctx,v.id,"Synthetic case","start");
      const send=(key:string,cmd:object)=>jobs.execute(ctx,id,cmd,key);
      await send("permit",{op:"decide",taskId:"approve",approve:true,result:"Approved locally"});
      return {id,send,detail:()=>jobs.detail(ctx,id,true),offer:(tools:string[])=>queue(repos,ctx,Date.now(),"Publisher",1,false,false,undefined,false,tools)};
    };
    const [x,y]=await Promise.all([setup(a),setup(b)]);
    expect((await x.offer(["gmail"])).ready).toEqual([]);
    expect((await x.offer(["slack"])).ready).toMatchObject([{id:x.id}]);
    expect(reads).toHaveLength(0);
    const reserve={op:"claim",taskId:"publish",toolkits:["slack"]};
    const begin={op:"begin",taskId:"publish",attempt:1};
    const [one,two]=await Promise.all([x.send("reserve",reserve),y.send("reserve",reserve)]);
    expect(decisionOf(one)).toMatchObject({stage:"claim",granted:1,stopped:false});
    expect(decisionOf(two)).toMatchObject({stage:"claim",missing:1,stopped:true});
    expect(one).toMatchObject({reservation:{next:"begin"}});
    expect(two).toMatchObject({change:{type:"connection_hold"}});
    expect((await y.offer(["slack"])).ready).toEqual([]);
    expect(new Set(reads)).toEqual(new Set([a.org,b.org]));
    allowed.delete(a.org);allowed.add(b.org);
    const [revoked,granted]=await Promise.all([x.send("denied",begin),y.send("again",reserve)]);
    expect(decisionOf(revoked)).toMatchObject({stage:"begin",missing:1,stopped:true});
    expect(revoked).toMatchObject({change:{type:"connection_hold",connection:{stage:"begin"}}});
    expect(granted).toMatchObject({reservation:{next:"begin"}});
    expect((await x.detail()).project.work.publish.begunAt).toBeUndefined();
    const replay=await Promise.all(Array.from({length:8},()=>y.send("go",begin)));
    expect(replay.map(decisionOf).filter(Boolean)).toEqual([{stage:"begin",granted:1,missing:0,unverified:0,stopped:false}]);
    expect(replay.filter(r=>r.work)).toHaveLength(1);
    expect(replay.filter(r=>r.replayed)).toHaveLength(7);
    const before=reads.length;
    await y.send("receipt",{op:"report",taskId:"publish",attempt:1,result:"Synthetic receipt",costMicros:1,success:true});
    expect(reads.length).toBe(before);
    expect(tokens.size).toBe(reads.length);
    expect(tokens.size).toBeGreaterThanOrEqual(4);
    const finished=await y.detail();
    expect(finished.project.state).toBe("completed");
    expect(JSON.stringify(finished.events)).not.toContain(b.org);
    await expect(jobs.detail(a.ctx,y.id)).rejects.toThrow();
    await x.send("cancel",{op:"cancel",reason:"Fixture closed"});
  }finally{
    http.closeAllConnections();http.close();
    await Promise.all([store.endSession(a.session),store.endSession(b.session)]);
  }
},60_000);
