// @vitest-environment node
import {expect,it} from "vitest";
import {resolve} from "node:path";
import {assemble} from "@/domain/studio/assemble";
import {snapshot} from "@/domain/studio/release";
import {shiftTransfer} from "@/domain/studio/examples/shift-transfer";
import {checkTransition} from "@/domain/studio/transitions/agent";
import {groups} from "@/domain/cloud/timed/protocol";
import {compileTimed} from "@/domain/cloud/timed/compile";
import {timedRequest} from "@/domain/cloud/timed/events";
import {drills,observationOrder,rehearseOrder} from "@/domain/cloud/timed/order";
import {advanceClock,commandSchema,startProject,type Identity} from "@/domain/cloud/runtime";
import {applyCommand} from "@/domain/cloud/transaction";
import {response} from "@/domain/cloud/records";
import {toolDescriptors} from "@/lib/mcp/tools";
import {workContract} from "../../workers/signals/session";
import {
  sealObservation,openObservation,matchObservation,runObservation,acceptsRecord,validLookup,
  recordDigest,validReceipt,observerContract,type JobRecord
} from "../../integrations/fabric1/observations.mjs";
import {dispatch,type ObserverEnv} from "../../workers/handoff";
import {lookup,recordPath} from "../../workers/handoff/reader";

const a=assemble(shiftTransfer()),source=await snapshot(a);
const q=await checkTransition(a,{show:"timed",preset:"transfer",timing:{}});
if(!("digest" in q))throw Error("Missing timing evidence.");
const plan=await compileTimed(source,{source:source.id,preset:"transfer",expected:q.digest});
const task=groups(plan)[0].stages[0].members[0];
const tool=toolDescriptors().find(t=>t.name==="work_project")!;
const projectId="prj_"+"6".repeat(32),version="bp_"+"4".repeat(32),at=1781100000000;
const owner:Identity={id:"owner",type:"user"};
const secret="test-dispatch-secret".repeat(3);
const actor=(role:string):Identity=>({id:role,type:"agent"});

class Bucket{
  content=new Map<string,{text:string;version:string}>();
  puts=0;
  async get(key:string){
    const r=this.content.get(key);
    if(!r)return null;
    return {size:Buffer.byteLength(r.text),version:r.version,text:async()=>r.text};
  }
  set(key:string,value:unknown){
    this.content.set(key,{version:"test_"+(++this.puts),text:JSON.stringify(value)});
  }
  async put(key:string,data:string,options:{onlyIf:{etagDoesNotMatch:"*"}}){
    expect(options.onlyIf.etagDoesNotMatch).toBe("*");
    if(this.content.has(key))return null;
    this.set(key,JSON.parse(data));
    return {};
  }
}


async function setup(managed=false,start=at){
  const p=startProject({id:projectId,version,input:"private input"},{at:start,plan,actor:owner});
  const order=observationOrder(p,plan,task,start,5,false);
  const {subject}=order;
  const file=await sealObservation(order);
  const {reference}=file;
  const approvals=new Bucket(),journal=new Bucket(),source=new Bucket();
  const approve=(f=file)=>approvals.set("approved/"+f.reference+".json",f);
  approve();
  const q=timedRequest(plan,p,task)!;
  const record:JobRecord={format:"fabric1.observed-job.v1",subject,evidence:"meter.a102",
    issued:q.issued,arrived:q.earliest,value:q.value};
  const place=(r:unknown=record)=>source.set("records/"+recordPath(subject),r);
  place();
  let clock=start;
  const commands:Record<string,unknown>[]=[];
  const replies=new Map<string,object>();
  const seen:unknown[]=[],routes:string[]=[],keys:string[]=[];
  const faults={extra:false,withdraw:false,drift:false,omit:false,badAck:false,late:false,
    expire:false,badLease:false,drop:0,unknown:false,noClaim:false};
  const mandate="mnd_"+"s".repeat(26),token="test-observer-0123456789012";
  const env:ObserverEnv={
    ALLOW_OBSERVATIONS:"true",TASK_COST_MICROS:"702",MAX_OBSERVER_MICROS:"5000",DISPATCH_SECRET:secret,
    FABRIC_MCP_URL:managed?"https://mcp.admetos.org/example":"https://fabric1.si/api/mcp",
    FABRIC_WORKER_TOKEN:token,...(managed?{FABRIC_MANDATE_ID:mandate}:{}),
    APPROVALS:approvals,JOURNAL:journal,
    RECORDS:{fetch:async req=>{
      expect(req.redirect).toBe("error");
      expect(req.headers.has("authorization")).toBe(false);
      seen.push(await req.clone().json());
      return lookup(req,{SOURCE:source});
    }}
  };
  function act(cmd:unknown,now=clock){
    const ctx={at:now,plan,actor:actor("observer")};
    const event=applyCommand(p,commandSchema.parse(cmd),ctx,advanceClock(p,ctx));
    return response(p,plan,event,now);
  }
  async function send(req:Request){
    expect(req.url).toBe(env.FABRIC_MCP_URL);
    expect(req.redirect).toBe("error");
    expect(req.headers.get("authorization")).toBe("Bearer "+token);
    const {id,params,method}=await req.json();
    const reply=(result:object)=>Response.json({jsonrpc:"2.0",id,result});
    routes.push(method==="tools/list"?method:params.name);
    if(faults.withdraw)approvals.content.clear();
    if(faults.expire)clock=order.before;
    const descriptor=faults.drift?{...tool,inputSchema:{type:"object",properties:{}}}:tool;
    if(method==="tools/list")return reply({tools:faults.extra?[tool,tool]:[descriptor]});
    if(params.name==="admetos_describe")return reply({structuredContent:{...descriptor,app:"pipes",name:"pipes_work_project"}});
    if(managed)expect(params).toMatchObject({name:"admetos_call",arguments:{name:"pipes_work_project",mandate}});
    else expect(params.name).toBe("work_project");
    const {project,key,...cmd}=managed?params.arguments.arguments:params.arguments;
    expect(project).toBe(p.id);
    commands.push(cmd);
    keys.push(key);
    if(faults.noClaim)throw new TypeError("lost");
    if(!replies.has(key))replies.set(key,act(cmd));
    const ack=structuredClone(replies.get(key)!) as ReturnType<typeof response>;
    if(cmd.op==="claim"){
      if(faults.omit)delete ack.work;
      if(faults.late)clock+=125000;
      if(faults.badLease)ack.work!.timed!.path+=".";
    }else{
      expect(cmd.op).toBe("report");
      if(faults.drop-->0)return new Response(null,{status:503});
      if(faults.badAck)ack.change.costMicros=3012;
      if(faults.unknown)return reply({isError:true});
    }
    return reply({structuredContent:ack});
  }
  const trigger=(body:unknown={reference},path="dispatch",auth=secret)=>dispatch(
    new Request("https://edge.local/v1/"+path,{method:"POST",headers:{authorization:"Bearer "+auth},
      body:typeof body==="string"?body:JSON.stringify(body)}),env,send,()=>clock);
  return {p,env,file,record,order,subject,trigger,send,act,approve,place,approvals,journal,source,seen,
    faults,keys,replies,commands,routes,set:(at:number)=>{clock=at;}};
}

it("keeps the private source blind and binds every field of a single timed seat",async()=>{
  const {order,subject,file,record,p}=await setup();
  expect(observerContract).toBe(workContract);
  expect(Object.keys(subject).sort()).toEqual(
    ["version","project","expected","review","task","attempt","path","unit","clock","round","seat"].sort());
  expect(validLookup({...subject,task:"../job"})).toBe(false);
  expect(validLookup({...subject,clock:{...subject.clock,dt:0}})).toBe(false);
  expect(validLookup({...subject,seat:0})).toBe(false);
  expect(validLookup({...subject,attempt:5})).toBe(false);
  expect(validLookup({...subject,target:1})).toBe(false);
  expect(acceptsRecord(subject,{...record,subject:{...subject,attempt:2}})).toBe(false);
  expect(acceptsRecord(subject,{...record,unit:subject.unit})).toBe(false);
  expect(acceptsRecord(subject,{...record,value:Infinity})).toBe(false);
  expect(acceptsRecord(subject,{...record,evidence:"bad\ntext"})).toBe(false);
  expect(acceptsRecord(subject,{...record,arrived:-1})).toBe(false);
  await expect(openObservation({...file,order:{...order,cap:1}})).rejects.toThrow("check_reference");
  await expect(openObservation({...file,url:"https://example.org"})).rejects.toThrow();
  await expect(sealObservation({...order,before:at+910000})).rejects.toThrow();
  expect(()=>observationOrder(p,plan,task,at,16,true)).toThrow();
  const copy=await openObservation(file);
  copy.order.subject.clock.unit="other";
  expect(copy.order).not.toEqual(file.order);
});

for(const managed of [false,true])it("persists one verified receipt through "+(managed?"Admetos":"a one-tool grant"),async()=>{
  const x=await setup(managed);
  const {env,file,record,subject,trigger,seen,keys,routes,commands,p}=x;
  x.faults.drop=1;
  expect((await trigger(undefined,"status")).status).toBe(404);
  const reply=await trigger(),report=await reply.json();
  expect(reply.status).toBe(200);
  expect(reply.headers.get("x-fabric1-replay")).toBe("0");
  expect(routes).toEqual(managed?["admetos_describe","admetos_call","admetos_call","admetos_call"]:
    ["tools/list","work_project","work_project","work_project"]);
  expect(seen).toEqual([subject]);
  expect(commands[0]).toMatchObject({taskId:task.id,op:"claim",readOnly:true,timed:true,
    timedGuard:{version,attempt:1,expected:subject.expected,review:subject.review,cap:5000,before:file.order.before}});
  expect(keys[1]).toBe(keys[2]);
  expect(commands[1]).toEqual(commands[2]);
  expect(x.replies.size).toBe(2);
  expect(report).toMatchObject({reference:file.reference,calls:3,status:"recorded",committedMicros:702,
    evidence:await recordDigest(subject,record),external_action_authorized:false,unresolvedMicros:0});
  expect(p.work[task.id]).toMatchObject({charged:702,phase:"done",evidence:record.evidence});
  expect(await matchObservation(file,report,record)).toEqual(report);
  for(const v of [subject.project,subject.expected,secret,env.FABRIC_WORKER_TOKEN!,record.evidence,"private input",subject.path])
    expect(JSON.stringify(report)).not.toContain(v);
  await expect(matchObservation(file,report,{...record,value:record.value+1})).rejects.toThrow("check_original_record");
  await expect(matchObservation(file,{...report,committedMicros:5001})).rejects.toThrow("check_receipt");
  x.set(file.order.before+999);
  x.approvals.content.clear();
  for(const path of ["dispatch","status"]){
    const again=await trigger(undefined,path);
    expect(again.headers.get("x-fabric1-replay")).toBe("1");
    expect(await again.json()).toEqual(report);
  }
  expect(seen).toHaveLength(1);
  expect(routes).toHaveLength(4);
});

it("gives genuine contrary evidence to Fabric1 and never auto-approves",async()=>{
  for(const patch of [{value:50},{issued:1},{arrived:9}]){
    const x=await setup();
    x.place({...x.record,...patch});
    const report=await (await x.trigger()).json();
    expect(report).toMatchObject({status:"stopped",calls:2,committedMicros:702,unresolvedMicros:0});
    expect(x.p.state).toBe("failed");
    expect(x.p.work[x.subject.review].phase).not.toBe("done");
    expect(JSON.parse(x.p.work[task.id].result!)).toMatchObject(patch);
    expect(x.commands.map(c=>c.op)).toEqual(["claim","report"]);
  }
});

it("holds a single attempt across simultaneous and separately resealed orders",async()=>{
  const x=await setup();
  const b=await sealObservation({...x.order,before:x.order.before-1000});
  x.approve(b);
  const replies=await Promise.all(Array.from({length:16},(_,i)=>x.trigger({reference:i%2===0?x.file.reference:b.reference})));
  expect(replies.filter(r=>r.status===200&&r.headers.get("x-fabric1-replay")==="0")).toHaveLength(1);
  expect(x.commands).toHaveLength(2);
  expect(x.p.work[task.id].charged).toBe(702);
  expect(x.journal.content.size).toBe(2);
  const receipts=await Promise.all([x.file,b].map(f=>x.trigger({reference:f.reference},"status")));
  expect(receipts.map(r=>r.status).sort()).toEqual([200,409]);
  expect(x.commands).toHaveLength(2);
});

it("never claims against missing, ambiguous or mismatched evidence or an unexpected command",async()=>{
  const x=await setup();
  const {file,trigger,record,subject,source,place}=x;
  expect((await trigger(undefined,"dispatch","wrong")).status).toBe(401);
  expect((await trigger(undefined,"other")).status).toBe(404);
  expect((await trigger(undefined,"dispatch?target=public")).status).toBe(404);
  expect((await trigger({...file,where:"replace"})).status).not.toBe(200);
  expect((await trigger({reference:file.reference,url:"file"})).status).toBe(400);
  expect((await trigger('{"reference":"wrong","reference":"'+file.reference+'"}')).status).toBe(400);
  expect((await trigger(" ".repeat(300))).status).toBe(413);
  source.content.clear();
  expect(await (await trigger()).json()).toEqual({status:"await_record"});
  for(const r of [{...record,subject:{...subject,clock:{...subject.clock,dt:3}}},{...record,secret:true},
    {...record,subject:{...subject,attempt:2}},{...record,evidence:" "},{...record,value:"wrong"}]){
    place(r);
    expect(await (await trigger()).json()).toEqual({status:"check_source"});
  }
  const key="records/"+recordPath(subject);
  const json=JSON.stringify(record);
  for(const raw of [json.replace('"issued":0','"issued":1e-400'),json.replace('"issued":0','"issued":0,"issu\\u0065d":4')," ".repeat(8193)]){
    source.content.set(key,{text:raw,version:"private"});
    expect((await trigger()).status).toBe(409);
  }
  expect(x.journal.content.size+x.commands.length+x.routes.length).toBe(0);
  place();
  expect((await trigger()).status).toBe(200);
});

it("requires an active operator approval and pinned role, schema, price and window",async()=>{
  for(const fault of ["extra","withdraw","drift","expire"] as const){
    const x=await setup();
    x.faults[fault]=true;
    expect((await x.trigger()).status).toBeGreaterThanOrEqual(400);
    expect(x.journal.content.size+x.commands.length).toBe(0);
  }
  const x=await setup();
  const {env,order,record,approve,trigger}=x;
  const sample=await sealObservation({...order,environment:"sample"});
  approve(sample);
  expect((await trigger({reference:sample.reference})).status).toBe(403);
  for(const patch of [{ALLOW_OBSERVATIONS:"false"},{TASK_COST_MICROS:"5001"},{TASK_COST_MICROS:"0x10"},
    {MAX_OBSERVER_MICROS:"4999"},{MAX_OBSERVER_MICROS:"-1"}]){
    const saved={...env};
    Object.assign(env,patch);
    expect((await trigger()).status).toBeGreaterThanOrEqual(400);
    Object.assign(env,saved);
  }
  x.set(order.issuedAt-1);
  expect((await trigger()).status).toBe(409);
  x.set(order.before-14999);
  expect((await trigger()).status).toBe(409);
  expect(x.seen.length+x.commands.length).toBe(0);
  const no={tools:async()=>[],call:async()=>{throw Error("unexpected");}};
  expect(await runObservation(no,sample,record,{now:()=>at})).toMatchObject({status:"held",reason:"check_environment"});
  expect(await runObservation(no,x.file,record,{now:()=>at})).toMatchObject({status:"held",reason:"check_worker_grant"});
});

it("holds uncertain leases and ambiguous billing for reconciliation without a second observation",async()=>{
  for(const [fault,calls] of [["drop",3],["noClaim",1],["badLease",1],["omit",1],["badAck",2],["late",1],["unknown",2]] as const){
    const x=await setup();
    if(fault==="drop")x.faults.drop=2;
    else x.faults[fault]=true;
    const report=await (await x.trigger()).json();
    expect(report,fault).toMatchObject({status:"check",calls,unresolvedMicros:5000,committedMicros:0});
    expect(await matchObservation(x.file,report,x.record)).toEqual(report);
    expect((await (await x.trigger()).json())).toEqual(report);
    expect(x.commands).toHaveLength(calls);
    expect(x.seen).toHaveLength(1);
    expect(x.p.work[task.id].charged).toBe(calls>1?702:0);
    expect(validReceipt({...report,reason:"secret"})).toBe(false);
    await expect(matchObservation(x.file,{...report,unresolvedMicros:1})).rejects.toThrow("check_receipt");
  }
});

it("rejects altered receipts and keeps an unfinished journal fenced",async()=>{
  const x=await setup();
  const report=await (await x.trigger()).json();
  const key="receipts/"+x.file.reference+".json";
  for(const patch of [{raw:"private"},{reason:"secret"},{environment:"sample"},{calls:99},{committedMicros:-1}]){
    x.journal.set(key,{...report,...patch});
    const check=await x.trigger();
    expect(check.status).toBe(409);
    expect(await check.json()).toEqual({status:"check_journal"});
  }
  x.journal.content.delete(key);
  for(const path of ["dispatch","status"]){
    expect(await (await x.trigger(undefined,path)).json()).toMatchObject({status:"check_pending"});
  }
  expect(x.commands).toHaveLength(2);
});

it("rehearses a copy of the project without changing the task or the order",async()=>{
  const {p,order}=await setup();
  const original=structuredClone(p);
  const all=await Promise.all(drills.map(name=>rehearseOrder(p,plan,order,name)));
  expect(all.map(x=>x.report.status)).toEqual(["recorded","stopped","stopped","recorded","check","check"]);
  expect(all.map(x=>x.spent)).toEqual([1000,1000,1000,1000,1000,0]);
  expect(all.every(x=>x.report.environment==="sample"&&validReceipt(x.report))).toEqual(true);
  expect(order.environment).toBe("workspace");
  expect(p).toEqual(original);
});


it("requires a dedicated portable assignment with no additional direct tools or unmandated gateway",async()=>{
  const {client}=await import(/* @vite-ignore */ resolve("integrations/fabric1/client.mjs"));
  const {assignment}=await import("../../integrations/fabric1/assignment.mjs");
  const {default:catalog}=await import("../../integrations/fabric1/catalog.json");
  const {assignmentBook}=await import("@/lib/skills/assignments");
  const pin=assignment(assignmentBook(),{mode:"task",skills:["run-handoff-observer"]});
  expect(pin).toMatchObject({mcpTools:["work_project"],capabilities:["runs:write"]});
  for(const managed of [true,false]){
    const x=await setup(managed,Date.now());
    const env={FABRIC_MCP_URL:x.env.FABRIC_MCP_URL,FABRIC_TOKEN:x.env.FABRIC_WORKER_TOKEN};
    const net=(target:URL,init:RequestInit)=>x.send(new Request(target,init));
    await expect(client(catalog,env,net).observation(x.file,x.record)).rejects.toThrow("choose_observer_assignment");
    if(managed)await expect(client(catalog,env,net,pin).observation(x.file,x.record)).rejects.toThrow("check_mandate_and_gateway");
    expect(x.routes).toEqual([]);
    const c=client(catalog,{...env,FABRIC_MANDATE_ID:x.env.FABRIC_MANDATE_ID},net,pin);
    if(!managed){
      x.faults.extra=true;
      expect(await c.observation(x.file,x.record)).toMatchObject({status:"held",reason:"check_worker_grant"});
      expect(x.commands.length).toBe(0);
      x.faults.extra=false;
    }
    expect(await c.observation(x.file,x.record,{costMicros:451})).toMatchObject({status:"recorded",calls:2,committedMicros:451});
    expect(x.p.work[task.id].charged).toBe(451);
  }
});

if(process.env.FABRIC1_EDGE_BUNDLES&&process.env.FABRIC1_WRANGLER_HOME){
  it("checks a lost report and simultaneous observation requests on compiled workerd with local R2",async()=>{
    const {localObservation}=await import("../support/observation-runtime");
    const {p,file,record,act}=await setup(false,Date.now());
    const report=await localObservation({file,tool,record,call:act});
    expect(report).toMatchObject({status:"recorded",calls:3,committedMicros:501});
    expect(p.work[task.id]).toMatchObject({phase:"done",charged:501});
  });
}
