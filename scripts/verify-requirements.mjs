// SYSTEMS_PRO=/path/to/systems-pro node scripts/verify-requirements.mjs
// Uses only the public synthetic fleet. No calls to workers or model services.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const studio=id=>load("@/domain/studio/"+id);
const {example}=studio("examples");
const {assemble}=studio("assemble");
const {explore}=studio("states");
const {eligible,trackCycle,serviceBounds,tracker,stagedCycle}=studio("service-cycle");
const {progressExercise,progressBounds,proposeProgress,checkRequests,certificate}=studio("progress-review");
const {collectRequests,ScheduleConflict}=studio("requirements");
const {replayPartition}=studio("progress");
const {capacity,kernel}=studio("capacity");
const repo=process.env.SYSTEMS_PRO;
assert(repo,"Set SYSTEMS_PRO to a reviewed Systems Pro checkout.");
const pin="2a43ecd143eb8410d6435496d3a6e59139937e8f";
const git=(...args)=>spawnSync("git",["-C",repo,...args],{encoding:"utf8"});
assert.equal(git("rev-parse","HEAD").stdout.trim(),pin);
assert.equal(git("diff","--quiet","HEAD","--","scripts/compose.py").status,0);

const source=assemble(example("fleet")), goals=eligible(explore(source)).map(r=>r.id);
const orders={grouped:goals,alternate:[...goals].sort((a,b)=>goals.indexOf(a)%3-goals.indexOf(b)%3)};
const sets=source.book.scenarios.map(s=>s.id);
const status={ready:0,impossible:0,inconsistent:0};
const summaries=[];
const digest=createHash("sha256");
let requiredChecks=0,unselectedChecks=0,unselectedMisses=0;
for(const [order,cycle] of Object.entries(orders)) {
  const {a,id}=trackCycle(source,cycle),g=explore(a);
  for(const preference of ["direct","preserve"]) for(let mask=1;mask<2**sets.length;mask++) {
    const ids=sets.filter((_,i)=>(mask>>i)&1);
    let result;
    try { result=proposeProgress(a,g,id,preference,source,ids); }
    catch(e) {
      assert(e instanceof ScheduleConflict);
      assert(ids.includes("reserve") && (ids.includes("handover") || ids.includes("solo")));
      assert.equal(e.current.state,0);
      assert.equal(e.prior.event,"east.grant_language");
      status.inconsistent++;
      digest.update(JSON.stringify([cycle,preference,ids,e.current,e.prior]));
      continue;
    }
    const {review:p,contract}=result;
    assert.equal(p.status,ids.includes("solo") ? "impossible" : "ready");
    status[p.status]++;
    const proof=certificate(a,g,p,undefined,source,contract);
    const r=collectRequests(a,g,ids);
    const base=replayPartition(a,g,id,preference,Int32Array.from(proof.rank),Int32Array.from(proof.removed),r.terms);
    const replay=checkRequests(a,stagedCycle(a,base),r);
    assert.deepEqual(replay.contract,proof.contract);
    assert.deepEqual(replay.review.book,proof.candidate);
    digest.update(JSON.stringify(proof));
    if(p.status!=="ready") {
      assert.equal(proof.candidate,undefined);
      assert.equal(p.path.stop,"cycle");
      continue;
    }
    assert.equal(p.next.findings.length,15);
    assert(p.next.ok && contract.ok);
    const bounds=progressBounds(p);
    const gaps=serviceBounds(g,p,tracker(g,id)).map(b=>b.returnWithin);
    assert(gaps.every(n=>Number.isInteger(n)&&n>0));
    for(const scenario of sets) {
      const check=progressExercise(proof.candidate,scenario);
      if(ids.includes(scenario)) {assert(check.ok);requiredChecks++;}
      else {unselectedChecks++; if(!check.ok)unselectedMisses++;}
    }
    if(mask===1 || mask===3) summaries.push({order,preference,ids,first:bounds.first,round:bounds.returnWithin,
      guards:bounds.guards,reachable:bounds.reachable,external:bounds.external,longestGap:Math.max(...gaps)});
  }
}

// Every lab reserves the maximum of its three exclusive runners. Sites
// operate concurrently. Check every cross-site choice with Systems Pro's
// independent additive composer and compare its worst case with Pion.
const records=[];
const teams=["language","vision","planning"];
for(const cost of [1,2,7,19]) for(const limit of [cost,2*cost-1,2*cost,3*cost].filter((n,i,v)=>v.indexOf(n)===i)) {
  const b=example("fleet");
  b.pools[0].limit=limit;
  b.definitions.find(d=>d.id==="runner").reservations[0].own=cost;
  const f=assemble(b), demand=capacity(f)[0];
  assert.equal(demand.engine,"pion-wasm");
  assert.equal(demand.peak,cost*2);
  const {a,id}=trackCycle(f,orders.grouped);
  const {review:p,contract}=proposeProgress(a,explore(a),id,"direct",f,["handover","west"]);
  assert.equal(contract.ok,demand.fits);
  assert.equal(!!p.book,demand.fits);
  assert(contract.checks.every(c=>c.missed===0 && c.fired===18));
  for(const east of teams)for(const west of teams) {
    const nodes={};
    for(const [site,team] of [["east",east],["west",west]]) {
      const part=demand.shares.find(s=>s.path===site+"."+team+".runner");
      assert.equal(part.own,cost);
      nodes[site+"_"+team]={uses:{accelerator:part.own}};
    }
    nodes.fleet={requires:Object.keys(nodes)};
    records.push({record:{schema:"systems.composition.v1",case:"policy",revision:1,limits:{accelerator:limit},
      evidence:{},nodes},expected:demand.peak,fits:demand.fits});
  }
}
const driver=`
import sys,json,importlib.util
spec=importlib.util.spec_from_file_location("systems",sys.argv[1])
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
for c in json.load(sys.stdin):
    result=m.evaluate(c["record"])
    assert result["external_action_authorized"] is False
    assert result["details"]["combined"]["known_demand"]=={"accelerator":c["expected"]}
    assert (result["status"]=="review")==c["fits"]
`;
const check=spawnSync("python3",["-B","-c",driver,resolve(repo,"scripts/compose.py")],{input:JSON.stringify(records),encoding:"utf8"});
assert.equal(check.status,0,check.stderr);
console.log(JSON.stringify({scope:"Synthetic fleet. All nonempty subsets of four command schedules for two orders and two preferences. Each reservation is checked separately.",
  status,requiredChecks,unselectedChecks,unselectedMisses,summaries,records:digest.digest("hex"),
  capacity:{kernel:kernel.wasm,systemsPro:pin,checks:records.length,expectedHolds:records.filter(r=>!r.fits).length}},null,2));
