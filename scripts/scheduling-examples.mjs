// Generate synthetic scheduling packets for the independent MLflow checker.
// Usage from the repository root: node scripts/scheduling-examples.mjs DIR
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {createJiti} from "jiti";
import {runStudy} from "../integrations/fabric1/study.mjs";
import {runBatch} from "../integrations/fabric1/batch.mjs";
import {schedulingMetrics} from "../integrations/fabric1/metrics.mjs";

const dir=process.argv[2];
assert(dir&&process.argv.length===3,"Use an empty output directory.");
const get=createJiti(import.meta.url,{alias:{"@":resolve("src"),"server-only":resolve("node_modules/server-only/empty.js")}});
const {createSample}=get("@/app/preview/sample");
const {inspectStress}=get("@/domain/cloud/stress/server");
const {assignedBatch}=get("@/domain/cloud/stress/assignment");
const {studyBridge}=get("@/components/cloud/stress/study-bridge");
const app=createSample();
const id=app.exampleStress();
const read=id=>app.read("?version="+id);
const entry=await app.read("?report="+id);
const v=await read(entry.version);
const transport=studyBridge({guest:true,read:app.read,write:app.write},"guest",new Map(),inspectStress);
const assignment=await assignedBatch(v,entry,{show:"batch",shift:10},read);
const run={budget:5,capture:true};
const studies=await runBatch(assignment,transport,run);
assert.equal(studies.status,"complete",JSON.stringify(studies.rows[0].result?.reason));
assert.deepEqual(studies.counts,{held:1,current:4});
const summary=await runBatch(assignment,transport,{...run,budget:2});
assert.equal(summary.status,"limited");
const study=await runStudy({format:"fabric1.study.v1",mix:assignment.mix,shift:10,
  source:{version:v.id,report:id}},transport,{capture:true,draft:true});
assert.equal(study.status,"confirmed",JSON.stringify(study.reason));
mkdirSync(dir,{recursive:true,mode:0o700});
for(const [key,value] of [["assembly",studies],["partial",summary],["retest",study]]){
  const packet=schedulingMetrics(value);
  const body=JSON.stringify(packet);
  assert(!/bp_|ev_|workspace|service recovery|S2_desk|System|handoff|candidate|user_|[a-f0-9]{64}/i.test(body));
  writeFileSync(join(dir,key+".json"),body+"\n",{flag:"wx",mode:0o600});
  console.log(key,packet.calls,packet.rows.map(r=>r.outcome).join(","),body.length);
}
