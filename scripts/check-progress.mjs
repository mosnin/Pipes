// Check the attached model, two local witnesses, and exact candidate.
// Optional second argument binds the certificate to an independently saved
// source book. A third argument binds a comma-separated list of required
// scenarios, in order. The verifier never runs the fixed-point search.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createJiti } from "jiti";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const mod=path=>load("@/domain/studio/"+path);
const {assemble}=mod("assemble");
const {explore,SEARCH}=mod("states");
const {replayPartition}=mod("progress");
const {collectRequests}=mod("requirements");
const {progressBounds,progressTrial,checkRequests}=mod("progress-review");
const {trackCycle,stagedCycle,serviceBounds,tracker,preservesSource}=mod("service-cycle");
const {BOUNDS}=mod("format");

function read(file) {
  const stat=statSync(file);
  assert(stat.isFile() && stat.size<=4_000_000,"Invalid file or size.");
  return JSON.parse(readFileSync(file,"utf8"));
}
function witness(rows) {
  assert(Array.isArray(rows) && rows.length<=SEARCH.nodes,"Invalid length.");
  assert(rows.every(n=>Number.isSafeInteger(n) && n>=-1 && n<=SEARCH.nodes),"Invalid number.");
  return Int32Array.from(rows);
}
function verify(file,expected,required) {
  if(!file) throw new Error("Usage: node scripts/check-progress.mjs proof.json [source.json [required,ids]]");
  const {format,source,rule,rank,removed,preference,candidate,checkpoint,trial,cycle,services,contract,...other}=read(file);
  assert(["fabric1.progress.v1","fabric1.progress.v2","fabric1.progress.v3"].includes(format) && Object.keys(other).length===0,"Invalid proof format.");
  assert(["preserve","direct"].includes(preference),"Invalid preference metadata.");
  assert(JSON.stringify(source).length<=BOUNDS.bytes,"Source too large.");
  const original=assemble(source);
  if(expected) assert.deepEqual(original.book,assemble(read(expected)).book,"Different source.");
  const staged=cycle===undefined ? undefined : trackCycle(original,cycle);
  if(staged) assert.equal(staged.id,rule,"Different service cycle.");
  const a=staged?.a ?? original;
  const g=explore(a);
  const r=tracker(g,rule);
  if(required!==undefined) assert.deepEqual(contract?.ids,required.split(","),"Different scenario requirements.");
  const requests=contract===undefined ? undefined : collectRequests(a,g,contract.ids);
  assert.equal(format,requests ? "fabric1.progress.v3" : r ? "fabric1.progress.v2" : "fabric1.progress.v1","Unexpected proof version.");
  if(staged) assert(preservesSource(original,g,rule),"Service monitor changed the source.");
  const base=replayPartition(a,g,rule,preference,witness(rank),witness(removed),requests?.terms);
  const {review:p,contract:checked}=checkRequests(a,staged ? stagedCycle(a,base) : base,requests);
  if(requests) assert.deepEqual(contract,JSON.parse(JSON.stringify(checked)),"Required scenario results differ.");
  const bounds=r && "projection" in p ? serviceBounds(g,p,r) : undefined;
  assert.deepEqual(services,bounds,"Different service bounds.");
  assert(p.status!=="unknown");
  if(trial!==undefined) {
    assert(typeof trial?.before?.id==="string","Invalid scenario ID.");
    const actual=progressTrial(original,p,trial.before.id);
    assert.deepEqual(trial,JSON.parse(JSON.stringify(actual)),"Scenario replay differs.");
  }
  const ready=p.status==="ready" && (!checked || checked.ok) && (!trial || trial.after?.ok);
  assert.deepEqual(candidate,ready ? p.book : undefined,"Candidate differs from verified controls.");
  assert.equal(checkpoint,ready ? p.checkpoint : undefined,"Checkpoint differs.");
  console.log(JSON.stringify({rule,model:expected ? "matched":"embedded",valid:true,
    states:g.nodes.length,winning:p.game.winning,startWins:p.game.rank[0]>=0,
    status:p.status,canApply:ready,contract:checked,scenario:trial?.after,reason:p.reason,bounds:progressBounds(p),services}));
}
try {
  assert(process.argv.length<=5,"Unexpected arguments.");
  verify(process.argv[2],process.argv[3],process.argv[4]);
} catch(error) {
  console.error("Verification failed.",String(error.message).split("\n")[0].slice(0,150));
  process.exitCode=1;
}
