// @vitest-environment node
import {generateKeyPairSync} from "node:crypto";
import {execFileSync,spawn} from "node:child_process";
import {once} from "node:events";
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {request} from "node:http";
import {createServer} from "node:https";
import {createServer as socket,type Server} from "node:net";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {createLocalJWKSet} from "jose";
import {expect,it} from "vitest";
import {admetosConfig} from "@/lib/admetos/config";
import {SESSION_COOKIE} from "@/lib/admetos/cookies";
import {discover} from "@/lib/admetos/oidc";
import {startSignIn,completeSignIn,currentSession} from "@/lib/admetos/flow";
import {convexAdmetosStore} from "@/lib/admetos/store";
import {createConvexRepositories} from "@/lib/repositories/convex";
import manifest from "../../public/.well-known/admetos-app.json";

async function listen(server:Server){
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();
  if(!address||typeof address==="string")throw Error("No local port");
  return address.port;
}
const local=process.env.FABRIC1_LOAD==="local"&&process.env.FABRIC1_BROWSER_CHECK==="local";
const directory=process.env.ADMETOS_ACCOUNTS_DIR;
const operatorTest=process.env.FABRIC1_OPERATOR_CHECK==="local";

// Use an actual signed Accounts exchange with the same database and session
// validation as the release build. This is a disposable loopback test only.
it.runIf(local&&!!directory)("measures guarded commands through an Accounts session in the built app",async()=>{
  if(process.env.CONVEX_URL!=="http://127.0.0.1:3210"||!process.env.PIPES_CONVEX_SERVER_KEY||
    !existsSync(".next/BUILD_ID")||[".env",".env.local",".env.production",".env.production.local"].some(f=>existsSync(f)))
    throw Error("Build an isolated checkout without environment files and run a disposable loopback Convex server.");
  const helpers=await import(/* @vite-ignore */resolve(directory!,"test/helpers.ts"));
  const env=await helpers.setup();
  const store=convexAdmetosStore();
  const temp=mkdtempSync(resolve(tmpdir(),"fabric1-browser-"));
  let end:string|undefined;
  try{
    const client=await helpers.register(env,manifest);
    const origin=new URL(manifest.homepage).origin;
    const identity={ADMETOS_ISSUER:helpers.ISSUER,ADMETOS_CLIENT_ID:client.clientId,ADMETOS_CLIENT_SECRET:client.clientSecret,
      NEXT_PUBLIC_APP_URL:origin,ADMETOS_SESSION_SECRET:crypto.randomUUID()+crypto.randomUUID()};
    const config=admetosConfig(identity)!;
    const fetchImpl:typeof fetch=async(input,init)=>{
      const url=new URL(input instanceof Request?input.url:String(input));
      if(url.origin!==helpers.ISSUER)throw Error("Unexpected issuer.");
      return env.app.request(url.toString(),init);
    };
    const discovery=await discover(helpers.ISSUER,fetchImpl);
    const jwks=createLocalJWKSet(await (await fetchImpl(discovery.jwks_uri)).json());
    const deps={config,store,secret:identity.ADMETOS_SESSION_SECRET,discovery,fetchImpl,jwks};
    const browser=new helpers.Browser(env);
    const first=await startSignIn({...deps,returnTo:"/monitor?tab=service"});
    const step=await helpers.signUpThroughPages(env,browser,{...first,app:client},
      {email:crypto.randomUUID()+"@example.test",org:"service"});
    const next=new URL(step.url);
    const callback=next.pathname==="/consent"?new URL(await helpers.consent(browser,step.url)):next;
    const signed=await completeSignIn({...deps,query:callback.searchParams,flowCookie:first.flowCookie});
    if(!signed.ok)throw Error("Local sign-in failed");
    const session=await currentSession({store,secret:deps.secret,cookie:signed.sessionCookie});
    if(!session||!session.emailVerified)throw Error("Local session failed");
    end=session.id;
    const repos=createConvexRepositories();
    const user=await repos.users.provision({name:session.name,email:session.email,externalId:session.externalId,workspaceId:session.workspaceId});
    await repos.entitlements.upsertPlanState({workspaceId:user.workspaceId,plan:"Builder",status:"active"});

    // Trust this temporary certificate only in the child server. The relay
    // has a fixed loopback destination and never records request contents.
    const crt=resolve(temp,"localhost.crt"),key=resolve(temp,"localhost.key");
    execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-days","1","-nodes","-subj","/CN=localhost",
      "-addext","subjectAltName=IP:127.0.0.1","-out",crt,"-keyout",key],{stdio:"ignore"});
    let exercise=false, injected=false, slowLease=false, leaseHeld=false;
    const relay=createServer({cert:readFileSync(crt),key:readFileSync(key)},(req,res)=>{
      const path=req.url;
      if(req.method!=="POST"||!path?.startsWith("/api/")){res.writeHead(404);res.end();return;}
      function forward(initial?:Buffer){
        const backend=request({method:"POST",host:"127.0.0.1",port:3210,path,headers:{...req.headers,host:"127.0.0.1:3210"}},reply=>{
        res.writeHead(reply.statusCode??502,reply.headers);reply.pipe(res);
      });
        backend.on("error",()=>{res.writeHead(502);res.end();});
        if(initial)backend.write(initial);
        req.pipe(backend);
      }
      if(slowLease&&!leaseHeld&&path==="/api/mutation"){
        req.once("data",(chunk:Buffer)=>{
          if(leaseHeld||!/^\{"path":"documents:commit"/.test(chunk.subarray(0,40).toString("utf8"))){
            forward(chunk);return;
          }
          leaseHeld=true;
          req.pause();
          setTimeout(()=>forward(chunk),1100);
        });
        return;
      }
      if(!exercise||injected||path!=="/api/query"){forward();return;}
      // Inject exactly one response before forwarding a read during the
      // disposable activity probe. Inspect only the function name prefix.
      req.once("data",(chunk:Buffer)=>{
        if(injected||!/^\{"path":"documents:(recent|get)"/.test(chunk.subarray(0,40).toString("utf8"))){
          forward(chunk);return;
        }
        injected=true;
        req.resume();
        res.writeHead(200,{"content-type":"application/json"});
        res.end(JSON.stringify({status:"error",errorMessage:"[Request ID: 1234abcd5678abcd] Server Error\nFunction execution timed out (maximum duration: 1s)"}));
      });
    });
    const db=await listen(relay);
    const listener=socket();
    const port=await listen(listener);
    listener.close();
    const baseURL="http://127.0.0.1:"+port;
    const common={NODE_ENV:"production" as const,PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:temp,NEXT_TELEMETRY_DISABLED:"1"};
    // A throwaway signing key stays inside this test server. The browser
    // receives only the exported record, public key and offline verifier.
    const signer=generateKeyPairSync("ed25519").privateKey.export({type:"pkcs8",format:"pem"});
    const app=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port",String(port)],{
      stdio:"ignore",env:{...common,...identity,
        PIPES_ADMIN_ALLOWLIST:operatorTest?session.email:"",
        FABRIC_AUDIT_SIGNING_KEY:String(signer),PIPES_USE_MOCKS:"false",NODE_EXTRA_CA_CERTS:crt,
        CONVEX_URL:"https://127.0.0.1:"+db,PIPES_CONVEX_SERVER_KEY:process.env.PIPES_CONVEX_SERVER_KEY}
    });
    try{
      const api=baseURL+"/api/cloud/metrics";
      const status=async(auth=false)=>(await fetch(api,{redirect:"manual",headers:{"X-Fabric-Workspace":session.workspaceId,
        ...(auth?{cookie:SESSION_COOKIE+"="+signed.sessionCookie}:{})}})).status;
      for(let i=0;i<100;i++){
        if(app.exitCode!==null)throw Error("Local server stopped");
        if(await status().catch(()=>0))break;
        await wait(100);
      }
      expect(await status()).toBe(401);
      expect(await status(true)).toBe(200);
      const authorized=(url:string)=>fetch(baseURL+url,{redirect:"manual",headers:{
        "X-Fabric-Workspace":session.workspaceId,cookie:SESSION_COOKIE+"="+signed.sessionCookie}});
      if(operatorTest){
        exercise=true;
        const response=await authorized("/api/cloud?activity=1");
        exercise=false;
        expect(response.status).toBe(200);
        expect(injected).toBe(true);
        // Send a real burst through the signed route. The relay delays
        // the first lease mutation once. It never logs a body or actor.
        const post=async(url:string,body:unknown)=>{
          const reply=await fetch(baseURL+url,{method:"POST",redirect:"manual",
            headers:{"X-Fabric-Workspace":session.workspaceId,cookie:SESSION_COOKIE+"="+signed.sessionCookie,
              origin:baseURL,"content-type":"application/json"},body:JSON.stringify(body)});
          expect(reply.status).toBe(200);
          return (await reply.json()).data;
        };
        const {example}=await import("@/domain/studio/examples");
        const {craneSweep}=await import("@/domain/studio/examples/crane-sweep");
        const {id:release}=await post("/api/studio",{book:example("crane")});
        const send=(body:unknown)=>post("/api/studio/sweep",body);
        const quote={...craneSweep,designs:9,partSize:4,finalists:6};
        const {id}=await send({release,quote});
        await send({release,command:{op:"start",request:quote,expected:id}});
        slowLease=true;
        const task={task:{id,part:0}};
        const results=await Promise.all(Array.from({length:4},()=>send(task)));
        expect(leaseHeld).toBe(true);
        const accepted=results.filter(x=>x.state==="accepted"&&!x.replayed);
        expect(accepted.length).toBe(1);
        expect(results.every(x=>x.state==="busy"||x.receipt===accepted[0].receipt)).toBe(true);
        expect(await send(task)).toMatchObject({state:"accepted",replayed:true,receipt:accepted[0].receipt});
      }
      const review=await authorized("/api/admin/release");
      expect(review.status).toBe(operatorTest?200:403);
      const payload=await review.json();
      if(operatorTest){
        expect(payload.data.sweepClaims.limits.perGroup).toBe(64);
        const claims=payload.data.sweepClaims;
        expect(claims.submitted).toBeGreaterThan(0);
        expect(claims.joined).toBeGreaterThan(0);
        expect(claims.observed).toBe(claims.joined);
        expect(claims).toMatchObject({active:0,waiting:0,limited:0,expired:0,refresh:0});
        expect(payload.data.storageRecovery.read.timeouts).toBeGreaterThan(0);
        expect(payload.data.storageRecovery.read.responses).toBeGreaterThan(0);
      }else{
        expect(JSON.stringify(payload)).not.toMatch(/storageRecovery|sweepClaims/);
      }
      const state=resolve(temp,"storage.json");
      writeFileSync(state,JSON.stringify({cookies:[{name:SESSION_COOKIE,value:signed.sessionCookie,domain:"127.0.0.1",path:"/",
        expires:-1,httpOnly:true,secure:true,sameSite:"Lax"}],origins:[]}),{mode:0o600});
      const file=resolve(temp,"local.cjs");
      const options={testDir:resolve("tests/e2e"),workers:1,outputDir:resolve(temp,"runs"),use:{baseURL,storageState:state,
        reducedMotion:"reduce",trace:"off",screenshot:"off",video:"off",launchOptions:{executablePath:process.env.FABRIC1_CHROMIUM}}};
      writeFileSync(file,"module.exports="+JSON.stringify(options));
      const specs=operatorTest?["installation-review.spec.ts"]:
        ["guard-monitor.spec.ts","monitoring.spec.ts","limited-grant.spec.ts","agent-grants.spec.ts","audit-export.spec.ts","mcp-catalog.spec.ts","role-grant.spec.ts","merge-access.spec.ts"];
      const suite=spawn(process.execPath,["node_modules/@playwright/test/cli.js","test","-c",file,...specs],{
        stdio:"inherit",env:{...common,NODE_ENV:"test",FABRIC1_DISPOSABLE:"1",FABRIC1_AUDIT_EXAMPLE:"1",FABRIC1_LEGACY_METRICS:process.env.FABRIC1_LEGACY_METRICS,
          FABRIC1_SCREENSHOTS:process.env.FABRIC1_SCREENSHOTS}
      });
      // Keep enough time to revoke the session and close the local listeners
      // even if a browser stops responding during a provider check.
      const timer=setTimeout(()=>suite.kill("SIGTERM"),425000);
      try{
        const [code]=await once(suite,"exit");
        expect(code).toBe(0);
      }finally{clearTimeout(timer);}
      await store.endSession(end);
      expect(await status(true)).toBe(401);
      end=undefined;
    }finally{
      app.kill("SIGTERM");
      relay.closeAllConnections();
      relay.close();
    }
  }finally{
    if(end)await store.endSession(end);
    env.sqlite.close();
    rmSync(temp,{recursive:true,force:true});
  }
},500000);
