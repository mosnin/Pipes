// @vitest-environment node
import {expect,it} from "vitest";
import {resolve} from "node:path";
import {planBatch,runBatch,requestFor,remainingBatch,type Batch} from "../../integrations/fabric1/batch.mjs";
import {assignedBatch} from "@/domain/cloud/stress/assignment";
import {inventory} from "@/domain/cloud/stress/library";
import {createSample} from "@/app/preview/sample";
import {inspectStress,verifyStress} from "@/domain/cloud/stress/server";
import {simultaneousLower} from "@/domain/cloud/stress/binomial";
import type {Report,Version} from "@/domain/cloud/records";
import {studyBridge} from "@/components/cloud/stress/study-bridge";
import profiles from "@/lib/mcp/profiles.json";
import manifest from "../../public/.well-known/admetos-app.json";

const key=(i:number)=>"bp_"+String(i).padStart(32,"0");
const options={seed:73231,trials:256,objective:"balanced" as const};
const batch:Batch={format:"fabric1.study-batch.v1",mix:[70,20,10],shift:10,
  items:[{id:"A",source:{version:key(1)},options},{id:"B",source:{version:key(2)},options}]};

function transport(){
  const app=createSample();
  const call=studyBridge({guest:true,read:app.read,write:app.write},"guest",new Map(),inspectStress);
  return {call,app};
}

it("omits a call withdrawn by a synchronous pause from both the receipt and the budget",async()=>{
  const gate=new AbortController();
  let sends=0;
  const value=await runBatch(batch,async()=>{sends++;throw new Error("unexpected send");},{
    budget:4,signal:gate.signal,onEvent(event){if(event.stage==="call")gate.abort();}
  });
  expect(value).toMatchObject({calls:0,status:"paused"});
  expect(value.rows[0].result?.steps).toEqual([]);
  expect(value.rows[1].status).toBe("pending");
  expect(sends).toBe(0);
});

it("validates every row before dispatch and refuses embedded authority or a smaller family",async()=>{
  expect(planBatch(batch)).toMatchObject({maximum:4,comparisons:4,methods:["evaluate_system","get_evaluation"]});
  expect(planBatch(batch,true)).toMatchObject({maximum:8,comparisons:4});
  const a=batch.items[0],b=batch.items[1];
  const blocked=[
    {},null,{...batch,items:Array(33).fill(b)},{...batch,draft:true},{...batch,budget:9},
    {...batch,comparisons:3},{...batch,comparisons:0},{...batch,comparisons:null},{...batch,comparisons:65},
    {...batch,shift:-1},{...batch,items:[a,{...b,id:"A"}]},{...batch,items:[{...b,id:"__proto__"}]},
    {...batch,items:[a,{...a,id:"C"}]},{...batch,items:[a,{...b,method:"launch_project"}]},
    {...batch,items:[a,{...b,options:{}}]},{...batch,items:[a,{...b,connections:{}}]}];
  let calls=0;
  const never=async()=>{calls++;throw new Error();};
  for(const input of blocked)expect(await runBatch(input,never,{budget:40,draft:true})).toMatchObject({status:"invalid",calls:0,rows:[]});
  for(const [budget,parallel] of [[0,1],[161,2],[1.5,1],[4,0],[4,5]])
    expect((await runBatch(batch,never,{budget,parallel})).status).toBe("invalid");
  const small=await runBatch(batch,never,{budget:3,draft:true});
  expect(small).toMatchObject({status:"limited",counts:{pending:2},calls:0});
  expect(calls).toBe(0);
});


it("assigns pinned definitions once and preserves installation references without generating new evaluations",async()=>{
  const {app}=transport();
  const raw=await app.read("?report="+app.exampleStress()) as Report;
  const v=await app.read("?version="+raw.version) as Version;
  const frames=v.hierarchy!.frames;
  const copy={...v,hierarchy:{...v.hierarchy!,frames:[...frames,{...frames[0],path:"other.contrast",adapted:true}]}};
  const read=async(id:string)=>await app.read("?version="+id) as Version;
  let count=0;
  const grouped=inventory(copy,raw);
  expect(grouped).toHaveLength(5);
  expect(grouped[1].paths).toHaveLength(2);
  expect(grouped[1].paths.at(-1)).toEqual({path:"other.contrast",adapted:true});
  const q={show:"batch",mix:[70,20,10],shift:10};
  const response=await assignedBatch(copy,raw,q,async id=>{count++;return read(id);});
  expect(count).toBe(4);
  expect(response).toMatchObject({format:"fabric1.study-batch.v1",comparisons:10});
  expect(response.items.every(t=>"report" in t.source&&!t.options)).toBe(true);
  expect(planBatch(response)).toMatchObject({maximum:5,comparisons:10,methods:["get_evaluation"]});
  const larger=await assignedBatch(copy,raw,{...q,comparisons:42},read);
  expect(larger.comparisons).toBe(42);
  const {call}=transport();
  const cross=await runBatch(response,call,{budget:5,parallel:1});
  expect(cross).toMatchObject({status:"stopped",calls:1});
  await expect(assignedBatch(copy,raw,q,async id=>({...await read(id),evaluationId:undefined}))).rejects.toThrow();
  await expect(assignedBatch(copy,raw,q,async id=>({...await read(id),id:"wrong"}))).rejects.toThrow();
  await expect(assignedBatch(copy,raw,{...q,full:true},read)).rejects.toThrow();
  const many=Array.from({length:32},(_,i)=>({...frames[0],version:"bp_"+i.toString(16).padStart(32,"0"),path:"part"+i}));
  await expect(assignedBatch({...v,hierarchy:{...v.hierarchy!,frames:many}},raw,q,read)).rejects.toThrow(/32/);
  expect(()=>inventory(v,{...raw,version:"wrong"})).toThrow();
  const note="ü".repeat(270000);
  expect(planBatch({...batch,items:[{id:"Test",source:{design:{name:"big",goal:note}},options}]}).error).toBe("batch_too_large");
  expect(planBatch({...batch,items:[batch.items[0],{...batch.items[0],id:"C",source:{version:key(1),target:.95}}]}).error).toBe("duplicate_study");
},90000);

it("binds the comparison count to actual trials, source proof, proposal and fresh holdout",async()=>{
  const {app,call}=transport();
  const report=await app.read("?report="+app.exampleStress()) as Report;
  const v=await app.read("?version="+report.version) as Version;
  const limits={mix:batch.mix,shift:10};
  const test=async (comparisons?:number)=>await inspectStress(v,report,{...limits,comparisons}) as {
    expected:string;verdict:string;proposed:{least:number};seed:number;comparisons?:number
  };
  const first=await test(),four=await test(4),maximum=await test(64);
  expect(first.verdict).toBe("review");
  expect(four).toMatchObject({comparisons:4,seed:first.seed,verdict:"uncertain"});
  expect(four.proposed.least).toBeLessThan(first.proposed.least);
  expect(maximum.proposed.least).toBeLessThan(four.proposed.least);
  expect(new Set([first.expected,four.expected,maximum.expected]).size).toBe(3);
  await expect(verifyStress(v,report,{...limits,comparisons:4,expected:first.expected})).rejects.toThrow(/changed/);
  for(const n of [-1,0,1,4.2,65])await expect(test(n)).rejects.toThrow();
  expect(()=>simultaneousLower(256,218,12,65)).toThrow();
  const requests:Batch={...batch,shift:0,items:[
    {id:"Service",source:{version:v.id,report:report.id}},
    {id:"New",source:{design:{name:"Different question",goal:"Independent review",policy:{target:.8}}},options}
  ]};
  const run=await runBatch(requests,call,{draft:true,budget:7,parallel:2});
  expect(run.status,JSON.stringify(run)).toBe("complete");
  const row=run.rows[0];
  expect(row.status).toBe("confirmed");
  expect(row.result?.comparisons).toBe(4);
  const draft=await app.read("?version="+row.result!.confirmation!.version) as Version;
  expect(draft.stress?.comparisons).toBe(4);
  expect(draft.stress?.expected).toEqual(row.result!.initial!.expected);
  expect(draft.state).toBe("draft");
  await app.write({action:"review",decision:"publish",version:draft.id,report:row.result!.confirmation!.report});
  expect((await app.read("?version="+draft.id) as Version).state).toBe("published");
},90000);

it("retains the family when continuing just pending work and excludes an interrupted first write",async()=>{
  const {call,app}=transport();
  const id=app.exampleStress();
  const {version}=await app.read("?report="+id) as Report;
  const input:Batch={...batch,items:[batch.items[0],{id:"Report",source:{version,report:id}}]};
  const result=await runBatch(input,call,{budget:1,parallel:4});
  expect(result).toMatchObject({status:"limited",calls:1,counts:{held:1,pending:1},peak:1});
  expect(result.rows[1].result).toMatchObject({comparisons:4,status:"held",reason:"uncertain"});
  const left=await remainingBatch(input,result);
  expect(left).toEqual({...batch,items:[batch.items[0]],comparisons:4});
  expect(requestFor(left!,0).comparisons).toBe(4);
  await expect(remainingBatch({...input,shift:9},result)).rejects.toThrow(/different_batch/);
  const stalled=await runBatch(input,async()=>{throw Object.assign(new Error("rate_limited"),{retryAfterSeconds:5});},
    {budget:3,parallel:1});
  expect(stalled).toMatchObject({status:"stopped",calls:1,retryAfterSeconds:5,counts:{pending:1,stopped:1}});
  expect((await remainingBatch(input,stalled))?.items).toEqual([input.items[1]]);
},90000);

it("uses one discovery for the assigned route, stops an outdated service and reads with one call",async()=>{
  const {client}=await import(/* @vite-ignore */ resolve("integrations/fabric1/client.mjs"));
  const log:string[]=[];
  const properties={report:{},stress:{properties:{}}};
  const api=client({profiles,tools:manifest.mcp.tools},
    {FABRIC_MCP_URL:manifest.mcp.url,FABRIC_PROFILE:"designer",FABRIC_TOKEN:"disposable-batch-fixture"},
    async (_url:URL,init:RequestInit)=>{
      const m=JSON.parse(String(init.body));
      log.push(m.method==="tools/list"?"list":m.params.name);
      return Response.json({jsonrpc:"2.0",id:m.id,result:m.method==="tools/list"?{tools:[
        {name:"get_evaluation",inputSchema:{properties}},
        {name:"evaluate_system",inputSchema:{properties:{version:{},trials:{},seed:{},rounds:{},objective:{}}}}
      ]}:{isError:true,content:[]}});
    });
  expect(await api.batch(batch,{budget:4})).toMatchObject({status:"stopped",calls:0,reason:"update_service"});
  expect(log.splice(0)).toEqual(["list"]);
  Object.assign(properties.stress.properties,{comparisons:{type:"integer"}});
  expect(await api.batch(batch,{budget:4,capture:true})).toMatchObject({status:"stopped",calls:0,reason:"update_service"});
  expect(log.splice(0)).toEqual(["list"]);
  const result=await api.batch(batch,{budget:4,parallel:2});
  expect(result).toMatchObject({status:"stopped",calls:2});
  expect(log.splice(0)).toEqual(["list","evaluate_system","evaluate_system"]);
  await api.batch({...batch,items:[{id:"R",source:{version:key(2),report:"ev_"+"2".repeat(32)}}]},{budget:1});
  expect(log).toEqual(["get_evaluation"]);
});
