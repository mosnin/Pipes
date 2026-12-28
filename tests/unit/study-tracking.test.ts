// @vitest-environment node
import {expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {schedulingMetrics,type ScheduleMetrics} from "../../integrations/fabric1/metrics.mjs";
import {runStudy,type StudyResult} from "../../integrations/fabric1/study.mjs";
import {runBatch} from "../../integrations/fabric1/batch.mjs";
import {createSample} from "@/app/preview/sample";
import {inspectStress} from "@/domain/cloud/stress/server";
import {assignedBatch} from "@/domain/cloud/stress/assignment";
import type {Report,Version} from "@/domain/cloud/records";
import {studyBridge} from "@/components/cloud/stress/study-bridge";

async function setup(){
  const app=createSample();
  const id=app.exampleStress();
  const report=await app.read("?report="+id) as Report;
  const read=async (id:string)=>await app.read("?version="+id) as Version;
  const v=await read(report.version);
  const send=studyBridge({guest:true,read:app.read,write:app.write},"guest",new Map(),inspectStress);
  const batch=await assignedBatch(v,report,{show:"batch",shift:10},read);
  const request={format:"fabric1.study.v1",mix:batch.mix,shift:10,source:{version:v.id,report:id}};
  return {send,v,report,request,batch};
}
function replaceTimes(record:ScheduleMetrics){
  const copy=structuredClone(record);
  for(const r of copy.rows)for(const s of r.steps){
    expect(s[2]).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(s[2])).toBe(true);
    s[2]=0;
  }
  return copy;
}
function compare(result:ScheduleMetrics,suffix:string){
  const source=readFileSync("connectors/mlflow/examples/schedule-"+suffix+".json","utf8");
  expect(replaceTimes(result)).toEqual(replaceTimes(JSON.parse(source)));
  expect(JSON.stringify(result)).not.toMatch(/bp_|ev_|desk|component|workspace|handoff|private|[0-9a-f]{64}/i);
}

it("reproduces both MLflow batch examples and drops all workspace fields including the agent label",async()=>{
  const {send,batch}=await setup();
  batch.items[0].id="Private";
  const full=await runBatch(batch,send,{budget:5,capture:true});
  expect(full.status).toBe("complete");
  const original=full.rows[0].result!.initial!;
  Object.assign(original,{extra:{private:"private-notes"}});
  Object.assign(original.counts!,{texts:["private-name"]});
  compare(schedulingMetrics(full),"assembly");
  const partial=await runBatch(batch,send,{budget:2,capture:true});
  expect(partial.status).toBe("limited");
  compare(schedulingMetrics(partial),"partial");
  expect(()=>schedulingMetrics({...partial,peak:4,parallel:4})).toThrow();
  expect(()=>schedulingMetrics({...partial,comparisons:4})).toThrow();
  expect(()=>schedulingMetrics({...partial,calls:1})).toThrow();
  const target=batch.items[1].source;
  if(!("report" in target))throw new Error("Expected a pinned report");
  const stopped=await runBatch(batch,(method,args)=>args.report===target.report
    ?Promise.reject(new Error("interrupted")):send(method,args),{parallel:1,budget:5,capture:true});
  expect(stopped.status).toBe("stopped");
  const x=schedulingMetrics(stopped);
  expect(x.rows[1].steps).toEqual([[3,0,expect.any(Number)]]);
  expect(x.rows[2].outcome).toBe("pending");
  expect(x.calls).toBe(2);
},90000);

it("tracks one original and a separate confirmation and permits a token-free local conversion",async()=>{
  const {request,send}=await setup();
  const normal=await runStudy(request,send);
  expect(normal.initial?.counts).toBeUndefined();
  expect(normal.steps[0].elapsedMs).toBeUndefined();
  expect(()=>schedulingMetrics(normal)).toThrow();
  const r=await runStudy(request,send,{draft:true,capture:true});
  expect(r.status,r.reason).toBe("confirmed");
  const packet=schedulingMetrics(r);
  compare(packet,"retest");
  const cli=(result:StudyResult)=>spawnSync(process.execPath,["integrations/fabric1/client.mjs","metrics"],
    {encoding:"utf8",input:JSON.stringify(result),env:{PATH:process.env.PATH,NODE_ENV:"test"}});
  const valid=cli(r);
  expect(valid.status,valid.stderr).toBe(0);
  expect(JSON.parse(valid.stdout)).toEqual(packet);
  const altered=structuredClone(r);
  altered.confirmation!.proposed.bound-=.00001;
  const refused=cli(altered);
  expect(refused.status).not.toBe(0);
  expect(refused.stdout).toBe("");
  expect(refused.stderr).not.toContain(r.confirmation!.report);
  const changes:((r:StudyResult)=>void)[]=[
    v=>v.shift=11,v=>v.comparisons=43,v=>v.initial!.target=.99,
    v=>v.initial!.counts!.rows[1][1][0]++,v=>v.initial!.counts!.rows[0][0][2]=0,
    v=>v.initial!.counts!.rows[0][0][9]=-1,v=>v.initial!.counts!.rows[0][0][6]=NaN,
    v=>v.initial!.proposed.mix=[50,40,10],v=>v.initial!.proposed.path=1,
    v=>v.confirmation!.counts!.policies=[[1,1],[1,1]],v=>v.steps[1].elapsedMs=Infinity,
    v=>v.steps[0].ok=false,v=>v.steps[1].tool="evaluate_system",v=>v.status="proposal"
  ];
  for(const mutate of changes){
    const copy=structuredClone(r);
    mutate(copy);
    expect(()=>schedulingMetrics(copy),String(mutate)).toThrow();
  }
},90000);

it("blocks a retest when aggregate evidence conflicts with the decision",async()=>{
  const {request,v,report}=await setup();
  const allowed=await inspectStress(v,report,{shift:10,counts:true});
  const seen:string[]=[];
  const stopped=await runStudy(request,async(name)=>{
    seen.push(name);
    const data=structuredClone(allowed) as {counts:{rows:number[][][]}};
    // A consistent paired table, but one extra late case on both sides.
    const c=data.counts.rows[1][1];
    c[2]--;c[3]++;c[8]--;c[9]++;
    return data;
  },{draft:true,capture:true});
  expect(stopped).toMatchObject({status:"stopped",reason:"check_study_counts"});
  expect(seen).toEqual(["get_evaluation"]);
  expect(stopped.initial).toBeUndefined();
  await expect(inspectStress(v,report,{shift:10,counts:true,path:1})).rejects.toThrow();
},90000);
