// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {shiftingService} from "@/domain/studio/examples/shifting";
import {search} from "@/domain/studio/recourse/search";
import {pin} from "@/domain/studio/recourse/record";
import {compileRound} from "@/domain/cloud/signals/compile";
import {groups} from "@/domain/cloud/signals/protocol";
import {compareReceipt,draftPass,openPass,runReceipt,seal,type SignalRole} from "@/domain/cloud/signals/pass";
import {rehearse} from "@/domain/cloud/signals/rehearse";
import {advanceClock,commandSchema,isReady,startProject,type Identity} from "@/domain/cloud/runtime";
import {response} from "@/domain/cloud/records";
import {applyCommand} from "@/domain/cloud/transaction";
import {toolDescriptors} from "@/lib/mcp/tools";
import {contract} from "../../integrations/fabric1/assignment.mjs";
import {sha256Hex} from "@/domain/runs/version";
import schema from "@/domain/cloud/signals/claim-schema.json";
import {workContract} from "../../workers/signals/session";
import {dispatch,type SignalEnv} from "../../workers/signals";
import {acquire} from "../../workers/signals/reader";

const source=assemble(shiftingService()),proof=await pin(source,search(source));
const plan=await compileRound({id:proof.source,book:source.book},{
  source:proof.source,expected:proof.expected,inspect:proof.inspect,hold:.25
},{parallelism:4});
const group=groups(plan)[0];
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

function setup(){
  const project=startProject({id:projectId,version,input:"private project input"},{at,plan,actor:owner});
  let clock=at;
  const now=()=>clock;
  function apply(identity:Identity,cmd:unknown){
    const ctx={actor:identity,plan,at:clock};
    return applyCommand(project,commandSchema.parse(cmd),ctx,advanceClock(project,ctx));
  }
  function ready(side:SignalRole){
    return (side==="Collector"?group.samples:group.controls).filter(t=>isReady(project,t)).map(t=>t.id);
  }
  function draft(side:SignalRole,selected=ready(side),sample=false){
    return draftPass(group,project,plan,{side,ready:ready(side),selected,now:clock,minutes:5,parallel:4,sample});
  }
  async function provision(side:SignalRole,managed=false,selected=ready(side)){
    const file=await seal(draft(side,selected));
    const {reference,pass}=file;
    const approvals=new Bucket(),journal=new Bucket(),samples=new Bucket();
    approvals.set("approved/"+reference+".json",file);
    const token="test-credential-"+side+"-0123456789";
    const mandate="mnd_"+"a".repeat(26);
    const env:SignalEnv={SIGNAL_ROLE:side,ALLOW_SIGNAL_PASSES:"true",MAX_PASS_MICROS:"400000",
      TASK_COST_MICROS:"807",DISPATCH_SECRET:secret,FABRIC_WORKER_TOKEN:token,
      FABRIC_MCP_URL:managed?"https://mcp.admetos.org/example":"https://fabric1.si/api/mcp",
      ...(managed?{FABRIC_MANDATE_ID:mandate}:{}),APPROVALS:approvals,JOURNAL:journal};
    const issued:string[]=[],wire:string[]=[],commands:Record<string,unknown>[]=[];
    const faults={drop:false,loseBoth:false,extra:false,wrongSchema:false,badRule:false,stale:false,wrongUnit:false,withdraw:false};
    if(side==="Collector")env.ACQUISITION={fetch:async r=>{
      const q=await r.clone().json();
      issued.push(q.ticket);
      expect(r.headers.has("authorization")).toBe(false);
      const {ticket,path,timeUnit,unit,expected}=q;
      const [project,task,attempt]=ticket.split(".");
      samples.set("samples/"+project+"/"+task+"/"+attempt+".json",{
        format:"fabric1.instrument.v1",ticket,path,timeUnit,unit:faults.wrongUnit?"bad":unit,expected,
        atMs:clock-(faults.stale?1:0),value:1.2345678
      });
      return acquire(r,{INSTRUMENTS:samples},now,async()=>{});
    }};
    const replies=new Map<string,unknown>();
    const send=async(r:Request)=>{
      const {id,params,method}=await r.json();
      expect(r.url).toBe(env.FABRIC_MCP_URL);
      expect(r.headers.get("authorization")).toBe("Bearer "+token);
      expect(r.redirect).toBe("error");
      const result=(value:unknown)=>Response.json({id,jsonrpc:"2.0",result:value});
      wire.push(method==="tools/list"?method:params.name);
      const descriptor=faults.wrongSchema?{...tool,inputSchema:{type:"object",properties:{}}}:tool;
      if(faults.withdraw)approvals.content.clear();
      if(method==="tools/list")return result({tools:faults.extra?[descriptor,tool]:[descriptor]});
      if(params.name==="admetos_describe")return result({structuredContent:{...descriptor,name:"pipes_work_project",app:"pipes"}});
      if(managed)expect(params).toMatchObject({name:"admetos_call",arguments:{mandate,name:"pipes_work_project"}});
      else expect(params.name).toBe("work_project");
      const {key,project:id2,...cmd}=managed?params.arguments.arguments:params.arguments;
      commands.push(cmd);
      expect(id2).toBe(project.id);
      if(!replies.has(key)){
        const change=apply(actor(side),cmd);
        const body=response(project,plan,change,clock);
        if(faults.badRule&&body.work?.signal?.kind==="confirm")body.work.signal.exact="99999999";
        replies.set(key,body);
        if(cmd.op==="report"&&(faults.drop||faults.loseBoth)){faults.drop=false;throw TypeError("lost");}
      }else if(faults.loseBoth)throw TypeError("lost");
      return result({structuredContent:replies.get(key)});
    };
    const go=(path="dispatch",body:unknown={reference},bearer=secret)=>dispatch(
      new Request("https://worker.internal/v1/"+path,{method:"POST",headers:{authorization:"Bearer "+bearer},
        body:JSON.stringify(body)}),env,send,now);
    return {go,env,file,reference,pass,approvals,journal,samples,issued,faults,wire,commands};
  }
  return {project,provision,apply,draft,now,advance:(ms:number)=>clock+=ms};
}

it("pins the installed contract, including the lease guard, and rehearses on a copy",async()=>{
  expect(contract(tool)).toBe(contract({inputSchema:schema}));
  expect(await sha256Hex(contract(tool))).toBe(workContract);
  const {draft,project}=setup();
  const before=structuredClone(project);
  const file=draft("Collector");
  expect(JSON.stringify(file)).not.toMatch(/private project input|confirm|control1|rules/);
  const demo=await rehearse(project,plan,file,{loss:true});
  expect(demo.comparison.confirmed).toBe(2);
  expect(demo.comparison.report).toMatchObject({calls:5,status:"complete",environment:"sample"});
  expect(demo.receipts).toBe(2);
  expect(project).toEqual(before);
  const lag=await rehearse(project,plan,file,{lagMs:61_000});
  expect(lag.comparison.confirmed).toBe(0);
});

it("completes both sides with distinct identities, concurrent delivery, a dropped ACK and independent approval",async()=>{
  const {provision,project,apply}=setup();
  const c=await provision("Collector");
  c.faults.drop=true;
  const results=await Promise.all(Array.from({length:8},()=>c.go()));
  expect(results.filter(r=>r.headers.get("x-fabric1-replay")==="0")).toHaveLength(1);
  const report=runReceipt.parse(await (await c.go("status")).json());
  expect(report).toMatchObject({calls:5,committedMicros:1614,unresolvedMicros:0,status:"complete"});
  expect(c.issued).toHaveLength(2);
  expect(c.commands.filter(q=>q.op==="claim")).toHaveLength(2);
  expect(compareReceipt(group,project,report,false).confirmed).toBe(2);
  expect(JSON.stringify([...c.journal.content.values()])).not.toMatch(/1\.2345678|private project input|test-credential|test-dispatch/);
  expect(JSON.stringify(report)).not.toMatch(/1\.2345678|reading|rules|test-credential|private project input|test-dispatch/);
  const count=c.wire.length;
  expect(await (await c.go()).json()).toEqual(report);
  expect(c.wire).toHaveLength(count);
  const d=await provision("Controller",true);
  expect(d.env.ACQUISITION).toBeUndefined();
  expect(d.pass.tasks).toHaveLength(4);
  const decision=runReceipt.parse(await (await d.go()).json());
  expect(decision.status).toBe("complete");
  expect(compareReceipt(group,project,decision,false).confirmed).toBe(4);
  expect(d.wire).toEqual(["admetos_describe",...Array(8).fill("admetos_call")]);
  expect(project.work.review.phase).toBe("pending");
  expect(apply(owner,{op:"decide",taskId:"review",approve:true,result:"Reviewed by a separate person."}).type).toBe("approved");
  expect(project.state).toBe("completed");
  expect(JSON.parse(project.work.review.result!).external_action_authorized).toBe(false);
});

it("refuses altered, unsigned sample, withdrawn, extra, incompatible or excessive passes before leasing",async()=>{
  for(const fault of ["altered","sample","extra","withdraw","schema","ceiling","charge","disabled","auth","args","expired","mandate","binding","role"]){
    const {provision,project,advance}=setup();
    const c=await provision("Collector",fault==="mandate");
    let ref=c.reference;
    switch(fault){
      case "altered":c.approvals.set("approved/"+ref+".json",{...c.file,pass:{...c.pass,before:c.pass.before-1}});break;
      case "sample":{
        const file=await seal({...c.pass,environment:"sample"});ref=file.reference;c.approvals.set("approved/"+ref+".json",file);break;
      }
      case "extra":c.faults.extra=true;break;
      case "withdraw":c.faults.withdraw=true;break;
      case "schema":c.faults.wrongSchema=true;break;
      case "ceiling":c.env.MAX_PASS_MICROS="100";break;
      case "charge":c.env.TASK_COST_MICROS="30000";break;
      case "disabled":delete c.env.ALLOW_SIGNAL_PASSES;break;
      case "expired":advance(300000);break;
      case "mandate":delete c.env.FABRIC_MANDATE_ID;break;
      case "binding":delete c.env.ACQUISITION;break;
      case "role":c.env.SIGNAL_ROLE="Controller";break;
    }
    const r=await c.go("dispatch",fault==="args"?{reference:ref,taskId:"sample2"}:{reference:ref},fault==="auth"?"bad":secret);
    expect(r.ok,fault).toBe(false);
    expect(c.commands,fault).toHaveLength(0);
    expect(c.issued,fault).toHaveLength(0);
    expect(c.journal.content.size).toBe(0);
    expect(project.work.sample1.attempt).toBe(0);
  }
});

it("rejects another attempt, version, round, budget or time at the server, without blocking an unrelated task",async()=>{
  const {project,apply}=setup();
  const pass={review:"review",attempt:1,version,before:at+1000};
  const base={op:"claim",signal:true,taskId:"sample1",readOnly:true,role:"Collector"};
  const guard={expected:proof.expected,cap:10000,pass};
  for(const wrong of [{attempt:2},{version:"bp_"+"1".repeat(32)},{review:"next"},{before:at}]){
    expect(apply(actor("Worker"),{...base,signalGuard:{...guard,pass:{...pass,...wrong}}}).type).toBe("idle");
  }
  expect(apply(actor("Worker"),{...base,signalGuard:{...guard,cap:1}}).type).toBe("idle");
  expect(project.work.sample1.attempt).toBe(0);
  expect(apply(actor("Worker"),{...base,taskId:"sample2",signalGuard:guard}).type).toBe("claimed");
  expect(apply(actor("Worker"),{...base,signalGuard:guard}).type).toBe("claimed");
});

it("holds stale acquisitions or changed controller rules without sharing raw data or issuing a false acknowledgement",async()=>{
  for(const fault of ["stale","wrongUnit","badRule"] as const){
    const {provision,project}=setup();
    const c=await provision("Collector");
    c.faults[fault]=true;
    const out=runReceipt.parse(await (await c.go()).json());
    if(fault==="badRule"){
      expect(out.status).toBe("complete");
      const d=await provision("Controller");
      d.faults.badRule=true;
      const blocked=runReceipt.parse(await (await d.go()).json());
      expect(blocked.status).toBe("stopped");
      expect(d.commands.every(q=>q.op==="claim")).toBe(true);
    }else{
      expect(out.status).toBe("stopped");
      expect(out.committedMicros).toBe(0);
      expect(c.commands.every(q=>q.op==="claim")).toBe(true);
    }
    expect(project.work.review.phase).toBe("pending");
  }
});

it("keeps a reservation visible after two lost replies and resolves the question against the ledger",async()=>{
  const {provision,project}=setup();
  const c=await provision("Collector",false,["sample1"]);
  c.faults.loseBoth=true;
  const report=runReceipt.parse(await (await c.go()).json());
  expect(report.status).toBe("stopped");
  expect(report.unresolvedMicros).toBe(c.pass.budgetMicros);
  expect(c.issued).toHaveLength(1);
  expect(compareReceipt(group,project,report,false).confirmed).toBe(1);
  expect(()=>compareReceipt(group,project,{...report,project:"prj_"+"2".repeat(32)},false)).toThrow();
  await expect(openPass({...c.file,reference:"fsp_"+"0".repeat(64)})).rejects.toThrow();
  expect(await (await c.go()).json()).toEqual(report);
  expect(c.issued).toHaveLength(1);
});

if(process.env.FABRIC1_EDGE_BUNDLES&&process.env.FABRIC1_WRANGLER_HOME){
  it("runs both compiled roles in workerd with real local R2 fences, an instrument binding and lost replies",async()=>{
    const {localEdge}=await import("../support/edge-runtime");
    const project=startProject({id:projectId,version,input:"No shared raw input."},{at:Date.now(),plan,actor:owner});
    for(const side of ["Collector","Controller"] as const){
      const selected=(side==="Collector"?group.samples:group.controls).map(t=>t.id);
      const file=await seal(draftPass(group,project,plan,{side,ready:selected,selected,now:Date.now(),
        minutes:5,parallel:4,sample:false}));
      const report=await localEdge({file,tool,call:(command,now)=>{
        const c={actor:actor(side),plan,at:now};
        const change=applyCommand(project,commandSchema.parse(command),c,advanceClock(project,c));
        return response(project,plan,change,now);
      }});
      expect(report.status).toBe(side==="Collector"?"stopped":"complete");
      expect(compareReceipt(group,project,report,false).confirmed).toBe(selected.length);
    }
    expect(project.work.review.phase).toBe("pending");
  },75000);
}
