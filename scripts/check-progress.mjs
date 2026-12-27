// Check the attached model, two local witnesses, and exact candidate.
// Optional second argument binds the certificate to an independently saved
// source book. The verifier never runs the fixed-point search.
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createJiti } from "jiti";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const mod=path=>load("@/domain/studio/"+path);
const {assemble}=mod("assemble");
const {explore,SEARCH}=mod("states");
const {replayPartition}=mod("progress");
const {progressBounds,progressTrial}=mod("progress-review");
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
function verify(file,expected) {
  if(!file) throw new Error("Usage: node scripts/check-progress.mjs proof.json [source.json]");
  const {format,source,rule,rank,removed,preference,candidate,checkpoint,trial,...other}=read(file);
  assert(format==="fabric1.progress.v1" && Object.keys(other).length===0,"Invalid proof format.");
  assert(["preserve","direct"].includes(preference),"Invalid preference metadata.");
  assert(JSON.stringify(source).length<=BOUNDS.bytes,"Source too large.");
  const a=assemble(source);
  if(expected) assert.deepEqual(a.book,assemble(read(expected)).book,"Different source.");
  const g=explore(a);
  const p=replayPartition(a,g,rule,preference,witness(rank),witness(removed));
  assert(p.status!=="unknown");
  if(trial!==undefined) {
    assert(typeof trial?.before?.id==="string","Invalid scenario ID.");
    const actual=progressTrial(a,p,trial.before.id);
    assert.deepEqual(trial,JSON.parse(JSON.stringify(actual)),"Scenario replay differs.");
  }
  const ready=p.status==="ready" && (!trial || trial.after?.ok);
  assert.deepEqual(candidate,ready ? p.book : undefined,"Candidate differs from verified controls.");
  assert.equal(checkpoint,ready ? p.checkpoint : undefined,"Checkpoint differs.");
  console.log(JSON.stringify({rule,model:expected ? "matched":"embedded",valid:true,
    states:g.nodes.length,winning:p.game.winning,startWins:p.game.rank[0]>=0,
    status:p.status,canApply:ready,scenario:trial?.after,reason:p.reason,bounds:progressBounds(p)}));
}
try {
  verify(process.argv[2],process.argv[3]);
} catch(error) {
  console.error("Verification failed.",String(error.message).split("\n")[0].slice(0,150));
  process.exitCode=1;
}
