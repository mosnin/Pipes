// Optional integration check against compiled Workers. Use only with local
// bundles. No cloud storage, account, instrument or credential is used.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {expect} from "vitest";
import {matchObservation,type JobRecord,type ObservationOrder} from "../../integrations/fabric1/observations.mjs";

type Bucket={
  put(key:string,body:string):Promise<unknown>;
  list():Promise<{objects:{key:string}[]}>;
};
type Runtime={
  getR2Bucket(binding:string,name:string):Promise<Bucket>;
  getWorker(name:string):Promise<{fetch(url:string,init:RequestInit):Promise<Response>}>;
  dispose():Promise<void>;
};

type Options={file:ObservationOrder;record:JobRecord;tool:object;call:(command:Record<string,unknown>,now:number)=>object};
const bearer="disposable-integration-secret-0123456789";
const grant="isolated-grant-01234567890";

export async function localObservation({file,record,tool,call}:Options){
  const {reference,order}=file;
  const prefix=process.env.FABRIC1_EDGE_BUNDLES!;
  const path=process.env.FABRIC1_WRANGLER_HOME!;
  const {Miniflare,convertV4MiniflareOptions:configure=(x:unknown)=>x}=createRequire(resolve(path,"package.json"))("miniflare") as {convertV4MiniflareOptions?:(config:unknown)=>unknown;Miniflare:new(options:unknown)=>Runtime};
  const worker="observer",date="2026-09-01";
  const calls:string[]=[],receipts=new Map<string,object>();
  let drop=true;
  const network=async(request:Request)=>{
    expect(request.url).toBe("https://fabric1.si/api/mcp");
    expect(request.headers.get("authorization")).toBe("Bearer "+grant);
    const {id,method,params}=await request.json();
    const reply=(result:object)=>Response.json({jsonrpc:"2.0",result,id});
    calls.push(method);
    if(method==="tools/list")return reply({tools:[tool]});
    expect(params.name).toBe("work_project");
    const {key,project,...cmd}=params.arguments;
    expect(project).toBe(order.subject.project);
    if(!receipts.has(key))receipts.set(key,call(cmd,Date.now()));
    if(cmd.op==="report"&&drop){drop=false;return new Response(null,{status:503});}
    const structuredContent=receipts.get(key);
    return reply({structuredContent});
  };
  const modules=(name:string,path:string)=>[{type:"ESModule",path,contents:readFileSync(resolve(prefix+"-"+name+"/"+path),"utf8")}];
  const mf=new Miniflare(configure({host:"127.0.0.1",workers:[
    {name:worker,compatibilityDate:date,compatibilityFlags:["fetch_redirect_error"],modules:modules(worker,"index.js"),
      bindings:{DISPATCH_SECRET:bearer,FABRIC_MCP_URL:"https://fabric1.si/api/mcp",
        FABRIC_WORKER_TOKEN:grant,TASK_COST_MICROS:"501",MAX_OBSERVER_MICROS:"5000",ALLOW_OBSERVATIONS:"true"},
      serviceBindings:{RECORDS:"records"},r2Buckets:["APPROVALS","JOURNAL"],outboundService:network},
    {name:"records",compatibilityDate:date,modules:modules("records","reader.js"),
      r2Buckets:["SOURCE"],outboundService:()=>new Response(null,{status:403})}
  ]}));
  try{
    const a=await mf.getR2Bucket("APPROVALS",worker);
    const j=await mf.getR2Bucket("JOURNAL",worker);
    const source=await mf.getR2Bucket("SOURCE","records");
    const w=await mf.getWorker(worker);
    const go=(op:string)=>w.fetch("https://observer.local/v1/"+op,{method:"POST",
      headers:{authorization:"Bearer "+bearer},body:JSON.stringify({reference})});
    expect((await go("dispatch")).status).toBe(403);
    await a.put("approved/"+reference+".json",JSON.stringify(file));
    expect((await go("dispatch")).status).toBe(409);
    expect(calls.length).toBe(0);
    const {project,task,attempt}=order.subject;
    const suffix=[project,task,attempt].join("/")+".json";
    await source.put("records/"+suffix,JSON.stringify(record));
    const results=await Promise.all(Array.from({length:12},()=>go("dispatch")));
    expect(results.map(r=>r.status).every(status=>[200,409].includes(status))).toBe(true);
    expect(results.filter(r=>r.headers.get("x-fabric1-replay")==="0")).toHaveLength(1);
    const count=calls.length;
    const report=await matchObservation(file,await (await go("status")).json(),record);
    expect(await (await go("dispatch")).json()).toEqual(report);
    expect(calls).toHaveLength(count);
    expect(calls.filter(c=>c==="tools/call")).toHaveLength(3);
    expect((await j.list()).objects.map(o=>o.key).sort()).toEqual(["receipts/"+reference+".json","starts/"+suffix]);
    expect(receipts.size).toBe(2);
    return report;
  }finally{await mf.dispose();}
}
