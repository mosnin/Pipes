// Optional integration check against compiled Workers. Use only with local
// bundles. No cloud storage, account, instrument or credential is used.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {expect} from "vitest";
import {runReceipt,type Envelope} from "@/domain/cloud/signals/pass";

type Bucket={
  put(key:string,body:string):Promise<unknown>;
  list():Promise<{objects:{key:string}[]}>;
};
type Runtime={
  getR2Bucket(binding:string,name:string):Promise<Bucket>;
  getWorker(name:string):Promise<{fetch(url:string,init:RequestInit):Promise<Response>}>;
  dispose():Promise<void>;
};
type Options={file:Envelope;tool:object;call:(command:Record<string,unknown>,now:number)=>object};
const bearer="disposable-integration-secret-0123456789";
const grant="isolated-grant-01234567890";

export async function localEdge({file,tool,call}:Options){
  const {reference,pass}=file;
  const prefix=process.env.FABRIC1_EDGE_BUNDLES!;
  const path=process.env.FABRIC1_WRANGLER_HOME!;
  const {Miniflare,convertV4MiniflareOptions:configure=(x:unknown)=>x}=createRequire(resolve(path,"package.json"))("miniflare") as {convertV4MiniflareOptions?:(config:unknown)=>unknown;Miniflare:new(options:unknown)=>Runtime};
  const isCollector=pass.role==="Collector";
  const worker=isCollector?"collector":"controller";
  const date="2026-09-01";
  const calls:string[]=[];
  let sources:Bucket|undefined;
  const receipts=new Map<string,object>();
  let drop=isCollector?2:0;
  const network=async(request:Request)=>{
    expect(request.url).toBe("https://fabric1.si/api/mcp");
    expect(request.headers.get("authorization")).toEqual("Bearer "+grant);
    const {id,method,params}=await request.json();
    const reply=(result:object)=>Response.json({jsonrpc:"2.0",result,id});
    calls.push(method);
    if(method==="tools/list")return reply({tools:[tool]});
    expect(params.name).toBe("work_project");
    const {key,project,...command}=params.arguments;
    expect(project).toBe(pass.project);
    if(!receipts.has(key)){
      const result=call(command,Date.now());
      receipts.set(key,result);
      if(isCollector&&command.op==="claim"){
        const t=pass.tasks.find(q=>q.task===command.taskId)!;
        await sources!.put("samples/"+project+"/"+t.task+"/"+t.attempt+".json",JSON.stringify({
          format:"fabric1.instrument.v1",ticket:[project,t.task,t.attempt].join("."),unit:t.unit,path:t.path,
          expected:pass.expected,timeUnit:pass.timeUnit,value:1.2345678,atMs:Date.now()
        }));
      }
    }
    if(command.op==="report"&&command.taskId===pass.tasks[0].task&&drop-- > 0)
      return new Response(null,{status:503});
    return reply({structuredContent:receipts.get(key)});
  };
  const mf=new Miniflare(configure({host:"127.0.0.1",workers:[
    {name:worker,compatibilityDate:date,compatibilityFlags:["fetch_redirect_error"],modules:[{type:"ESModule",path:"index.js",contents:readFileSync(resolve(prefix+"-"+worker+"/index.js"),"utf8")}],
      bindings:{DISPATCH_SECRET:bearer,SIGNAL_ROLE:pass.role,FABRIC_MCP_URL:"https://fabric1.si/api/mcp",
        FABRIC_WORKER_TOKEN:grant,TASK_COST_MICROS:"501",MAX_PASS_MICROS:"400000",ALLOW_SIGNAL_PASSES:"true"},
      serviceBindings:isCollector?{ACQUISITION:"instruments"}:{},
      r2Buckets:["APPROVALS","JOURNAL"],outboundService:network},
    {name:"instruments",compatibilityDate:date,modules:[{type:"ESModule",path:"reader.js",contents:readFileSync(resolve(prefix+"-instruments/reader.js"),"utf8")}],
      r2Buckets:["INSTRUMENTS"],outboundService:()=>new Response(null,{status:403})}
  ]}));
  try{
    const a=await mf.getR2Bucket("APPROVALS",worker);
    const j=await mf.getR2Bucket("JOURNAL",worker);
    sources=await mf.getR2Bucket("INSTRUMENTS","instruments");
    const w=await mf.getWorker(worker);
    const go=(op:string)=>w.fetch("https://signals.local/v1/"+op,{method:"POST",
      headers:{authorization:"Bearer "+bearer},body:JSON.stringify({reference})});
    expect((await go("dispatch")).status).toBe(403);
    await a.put("approved/"+reference+".json",JSON.stringify(file));
    const responses=await Promise.all(Array.from({length:8},()=>go("dispatch")));
    expect(responses.map(r=>r.status).every(status=>[200,409].includes(status))).toBe(true);
    expect(responses.filter(r=>r.headers.get("x-fabric1-replay")==="0")).toHaveLength(1);
    const count=calls.length;
    const report=runReceipt.parse(await (await go("status")).json());
    expect(await (await go("dispatch")).json()).toEqual(report);
    expect(calls).toHaveLength(count);
    expect((await j.list()).objects).toHaveLength(pass.tasks.length+2);
    expect(receipts.size).toBe(pass.tasks.length*2);
    return report;
  }finally{await mf.dispose();}
}
