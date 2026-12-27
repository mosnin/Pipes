// Execute both Wrangler bundles with real Cloudflare service bindings and
// local R2 semantics. All outbound MCP calls terminate in the local engine.
// Usage: node scripts/check-observation-worker.mjs FLEET_JS OBSERVATIONS_JS
import {strict as assert} from "node:assert";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createJiti} from "jiti";
const require=createRequire(import.meta.url);
const {Miniflare,Response:WorkerResponse=Response,convertV4MiniflareOptions=options=>options}=require("miniflare");
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const from=name=>load("@/domain/"+name);
const {dispatchPlan,planDigest}=from("cloud/measurement-plan");
const {finalize,transition,startProject,status,commandSchema}=from("cloud/runtime");
const {response}=from("cloud/records");
const {snapshot}=from("studio/release");
const {commissioning}=from("studio/decision/bench");
const {decision}=from("studio/decision/simulate");
const a=from("studio/assemble").assemble(from("studio/examples/cooling").cooling());
const rack=await snapshot(a);
const calc=decision(a,commissioning());
const expected=await planDigest(rack.id,calc.spec);
const {plan}=await dispatchPlan(rack,{source:rack.id,expected});
const actor={type:"agent",id:"observer"};
let p,counter=0;
const fakeSecret="fake-dispatch-secret-in-local-test-"+String(Date.now());
const result={model:expected,projects:0,requests:0,verified:0,invalid:0,outside:0,reviews:0,readings:0,tokens:0};
const make=()=>{
  result.projects++;
  return startProject({id:"prj_"+(++counter).toString(16).padStart(32,"0"),input:"Private input",version:"test"},
    {plan,at:Date.now(),actor:{type:"user",id:"owner"}});
};
const fleet=JSON.parse(readFileSync("workers/fleet/wrangler.observer.jsonc","utf8"));
const records=JSON.parse(readFileSync("workers/observations/wrangler.jsonc","utf8"));
assert.equal(records.name,fleet.services[0].service);
assert.deepEqual(fleet.services.map(b=>b.binding),["OBSERVATIONS"]);
assert.equal(records.workers_dev||fleet.workers_dev||fleet.preview_urls||records.preview_urls,false);
const mode={modules:true,outboundService:async()=>{throw Error("Unexpected network access.");}};
const mf=new Miniflare(convertV4MiniflareOptions({workers:[{
  ...mode,name:"fleet",compatibilityFlags:fleet.compatibility_flags,compatibilityDate:fleet.compatibility_date,script:readFileSync(process.argv[2],"utf8"),
  bindings:{FABRIC_WORKER_TOKEN:"local-observer-grant",DISPATCH_SECRET:fakeSecret,FABRIC_MCP_URL:"https://fabric1.si/api/mcp",...fleet.vars},
  serviceBindings:{OBSERVATIONS:"records"},
  outboundService:async request=>{
    result.requests++;
    try {
    assert.equal(request.url,"https://fabric1.si/api/mcp?profile=worker");
    assert.equal(request.headers.get("authorization"),"Bearer local-observer-grant");
    const {id,params}=await request.json();
    assert.equal(params.name,"work_project");
    const {project,key,...args}=params.arguments;
    assert.equal(project,p.id);
    assert(key);
    if(args.op==="claim")assert.deepEqual([args.role,args.measurement,args.readOnly],["Observer",true,true]);
    else {
      assert.equal(args.op,"report");
      assert.equal(args.route,undefined);
      assert.equal(args.usage,undefined);
      assert(!args.result.includes("Private input"));
    }
    const at=Date.now();
    const change=transition(p,commandSchema.parse(args),{actor,plan,at});
    finalize(p,plan,[],at);
    const ack=response(p,plan,change,at);
    return WorkerResponse.json({jsonrpc:"2.0",id,result:{structuredContent:ack}});
    }catch(error){console.error(error);throw error;}
  }
},{
  ...mode,name:"records",compatibilityDate:records.compatibility_date,script:readFileSync(process.argv[3],"utf8"),r2Buckets:["TRIALS"]
}]}));
try{
  const db=await mf.getR2Bucket("TRIALS","records");
  async function submit(model,variant="exact"){
    const state=status(p,plan,Date.now()),task=plan.tasks.find(t=>t.id===state.ready[0]);
    assert(task.measurement);
    const {bands:_bands,...conditions}=task.measurement;
    const key="projects/"+p.id+"/"+task.id+".json";
    const trial={format:"fabric1.trial.v1",trial:"trial-"+task.id,
      request:{...conditions,project:p.id,task:task.id},value:calc.signals[model][conditions.test].fine};
    if(variant==="mismatch")trial.request.settings={...conditions.settings,load:25};
    if(variant==="outside")trial.value=303;
    if(variant==="unrelated")trial.request.project="prj_"+"d".repeat(32);
    if(variant==="time")trial.request.timeUnit="minute";
    if(variant==="units")trial.request.unit="kw";
    if(variant==="pointer")trial.trial="http://untrusted.invalid/";
    if(variant==="unsupported")trial.format="fabric1.trial.v0";
    if(variant!=="missing") {
      const body=JSON.stringify(trial);
      await db.put(key,variant==="large"?body+" ".repeat(65537):variant==="ambiguous"?body.replace("{",'{"value":4,'):body);
    }
    const res=await mf.dispatchFetch("https://local.test/v1/dispatch",{
      method:"POST",headers:{authorization:"Bearer "+fakeSecret,"content-type":"application/json"},
      body:JSON.stringify({project:p.id,key:task.id,count:1})
    });
    const received=await res.json();
    assert.equal(res.status,200,JSON.stringify(received));
    const verdict=received.items[0].status;
    assert(!JSON.stringify(received).includes(trial.trial));
    const entry=p.work[task.id];
    if(variant==="exact") {
      assert.equal(verdict,"reported");
      assert(entry.evidence?.startsWith("r2."));
      assert.equal(entry.trial,trial.trial);
      result.readings++;
    }else if(variant==="outside") {
      assert.equal(verdict,"outside");assert.equal(p.state,"failed");result.outside++;
    }else{
      assert.equal(verdict,"unsuccessful");
      assert.equal(entry.route,undefined);assert.equal(entry.trial,undefined);
      assert.equal(entry.phase,"pending");result.invalid++;
    }
  }
  for(let i=0;i<4;i++) {
    p=make();
    await submit(i);await submit(i);
    const review=status(p,plan,Date.now()).reviews;
    assert.equal(review.length,1);
    assert.equal(plan.tasks.find(t=>t.id===review[0]).title,"Review A"+(i+1));
    assert.equal(p.state,"running");result.reviews++;result.verified++;
  }
  for(const problem of ["missing","mismatch","unrelated","time","units","pointer","unsupported","large","ambiguous","outside"]){
    p=make();await submit(0,problem);
  }
  assert.equal(result.requests,36);
  assert.equal(result.invalid,9);
  console.log(JSON.stringify({...result,environment:"Local workerd with R2 and in-process Fabric1 command handling"},null,2));
}finally{await mf.dispose();}
