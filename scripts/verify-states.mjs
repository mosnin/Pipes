// An optional independent check of the generated TLA+ model.
// Usage: node scripts/verify-states.mjs /absolute/path/to/tla2tools.jar
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createJiti } from "jiti";
import assert from "node:assert/strict";

if (!process.argv[2]) throw new Error("Supply the official TLA+ 1.8.0 tools jar.");
const jar = resolve(process.argv[2]);
const hash = (v) => createHash("sha256").update(v).digest("hex");
const digest = hash(readFileSync(jar));
assert.equal(digest,"9b36e67cd0e1200c7c9cb7cb33ee3b23ace9df55d15e90a9a939f04a5a771ea1");
const load = createJiti(import.meta.url,{alias:{ "@":resolve("src") }});
const { assemble } = load("@/domain/studio/assemble");
const { explore,propose,witness } = load("@/domain/studio/states");
const { progress } = load("@/domain/studio/progress");
const { tla } = load("@/domain/studio/state-export");
const { example,blank } = load("@/domain/studio/examples");
const { editDefinition } = load("@/domain/studio/editing");

function controller(loops=false,stuck=false) {
  const a=assemble(blank("Case transitions"));
  const protocol={
    initial:"idle", states:[{id:"idle",name:"Idle"},{id:"moving",name:"Moving"},{id:"end",name:"Finished",terminal:true}],
    transitions:[
      ...Array.from({length:10},(_,i)=>({from:"idle",on:"entry_"+i,to:"moving"})),
      {from:"idle",on:"progress",to:"moving"},
      ...(!stuck ? [{from:"moving",on:"progress",to:"end"}] : []),
      ...(loops ? [{from:"moving",on:"defer",to:"moving"}] : [])
    ],
    rules:[{id:"finish",kind:"eventually",name:"Finish",when:[{state:"end"}]}]
  };
  return explore(assemble(editDefinition(a,"",[{op:"protocol",value:protocol}])));
}

function verify(id,graph) {
  const dir=mkdtempSync(join(tmpdir(),"fabric-verify-"));
  const spec=tla(graph.network);
  assert.equal(graph.complete,true);
  try {
    writeFileSync(join(dir,"FabricSystem.tla"),spec.module);
    function run(name,config,kind) {
      writeFileSync(join(dir,name),config);
      const check=spawnSync("java",["-XX:+UseParallelGC","-Xmx512m","-cp",jar,"tlc2.TLC",
        "-workers","1","-fp","0","-seed","42","-metadir","states","-config",name,"FabricSystem"],{
        cwd:dir,encoding:"utf8",timeout:90000,maxBuffer:1024*1024
      });
      if (check.error) throw check.error;
      const output=check.stdout+"\n"+check.stderr;
      const actual=check.status===0 && output.includes("No error has been found") ? "pass" :
        check.status===12 && /Invariant Safe\d+ is violated/.test(output) ? "invariant" :
        check.status===13 && /Temporal propert(?:y|ies) Progress\d+(?:(?:, |,? and )Progress\d+)* (?:was|were) violated/.test(output) ? "progress" :
        check.status===11 && /Deadlock reached/.test(output) ? "deadlock" : "unexpected";
      assert.equal(actual,kind,id+" "+name+"\n"+output.slice(-1800));
      if(kind==="progress") {
        const reported=output.match(/Temporal propert[^\n]+ violated/)[0].match(/Progress\d+/g);
        for(const label of reported) {
          const rule=graph.network.rules[Number(label.slice(8))];
          assert.equal(graph.findings.find(f=>f.rule.id===rule.id)?.verdict,"fail",id+" "+rule.id);
        }
      }
      const steps=[...output.matchAll(/^State \d+: <E(\d+) /gm)].map((m)=>graph.network.actions[Number(m[1])].id);
      const distinct=Number(output.match(/(\d+) distinct states found/)?.[1]);
      assert(Number.isSafeInteger(distinct));
      return {result:actual,distinct,...(steps.length ? {steps} : {})};
    }
    const unsafe=graph.findings.find((f)=>f.rule.kind==="forbid" && f.verdict==="fail");
    const dead=graph.deadlocks.length>0;
    const safety=run("FabricSystem.cfg",spec.config,unsafe ? "invariant" : dead ? "deadlock" : "pass");
    if (unsafe) assert.deepEqual(safety.steps,witness(graph,unsafe).map((s)=>graph.network.actions[s.action].id));
    const delayed=graph.findings.some((f)=>(f.rule.kind==="eventually" || f.rule.kind==="recur") && f.verdict==="fail");
    const progress=spec.temporal && !dead ? run("Progress.cfg",spec.temporal,delayed ? "progress" : "pass") : undefined;
    return {id,spec:hash(spec.module),reachable:graph.nodes.length,transitions:graph.edges.length,safety,progress};
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

const drive=assemble(example("drive"));
const unsafe=explore(drive), safe=propose(drive,unsafe).next;
const press=assemble(example("line")), raw=explore(press);
const policy=progress(press,raw,"pair"), fast=progress(press,raw,"pair","direct");
assert.equal(policy.status,"ready");
assert.equal(fast.status,"ready");
const {trackCycle,trackEvent}=load("@/domain/studio/service-cycle");
const lab=assemble(example("lab")), keys=["language.served","vision.served","planning.served"];
const {a:monitored,id}=trackCycle(lab,keys);
const tracked=explore(monitored), balanced=progress(monitored,tracked,id);
assert.equal(balanced.status,"ready");
function finite(missing) {
  const b=blank("Terminal");
  b.definitions[0].protocol={initial:"start",states:[{id:"start",name:"Start"},{id:"end",name:"End",terminal:true}],
    transitions:[{from:"start",to:"end",on:"finish"}],
    rules:["alpha","beta"].map(id=>({id,kind:"reach",name:id,when:[{state:missing && id==="alpha"?"start":"end"}]}))};
  return explore(trackCycle(assemble(b),["alpha","beta"]).a);
}
const fleet=assemble(example("fleet"));
const goals=keys.flatMap(id=>["east."+id,"west."+id]);
const multi=trackCycle(fleet,goals);
const coordinated=progress(multi.a,explore(multi.a),multi.id);
assert.equal(coordinated.status,"ready");
const {proposeProgress}=load("@/domain/studio/progress-review");
const grouped=trackCycle(fleet,["east","west"].flatMap(site=>keys.map(k=>site+"."+k)));
function requested({a,id},required,source=fleet) {
  const {review,contract}=proposeProgress(a,explore(a),id,"direct",source,required);
  assert.equal(review.status,"ready");
  assert.equal(contract.ok,true);
  return review.next;
}
const both=["handover","west"];
const gauge=proposeProgress(press,raw,"pair","direct",undefined,["two_pairs"]);
assert.equal(gauge.contract.ok,true);
function burst(mode,values) {
  return requested({a:trackEvent(grouped.a,{event:"east.grant_language",mode,values}),id:grouped.id},[...both,"solo"]);
}
const meters=example("line");
for(const d of meters.definitions) {
  const event=d.id==="line" ? "transfer" : d.id==="cell" ? "handoff" : d.id==="fixture" ? "eject" : undefined;
  if(event) d.protocol.counter={id:"meter",event,mode:"wrap",values:3};
}
const counted=assemble(meters);
const companion=proposeProgress(counted,explore(counted),"pair","direct",undefined,["two_pairs"]);
assert.equal(companion.contract.ok,true);
const peak=assemble(example("bursts")),stressed=trackCycle(peak,goals);
function peakChecks(local) {
  const counter=local ? {definition:"lab",event:"grant_language"} : {event:"east.grant_language",also:["west.grant_language"]};
  const a=trackEvent(stressed.a,{...counter,mode:"saturate",values:5});
  return requested({a,id:stressed.id},[...both,"solo","ten","twelve","mirror"],peak);
}
const models=[
  verify("peak-two-counters",peakChecks(true)),verify("peak-shared-counter",peakChecks(false)),
  verify("fleet-repeat-three",burst("wrap",3)),verify("fleet-hold-three",burst("saturate",4)),
  verify("line-five-counters",companion.review.next),
  verify("fleet-grouped-shifts",requested(grouped,both)),verify("fleet-alternating-shifts",requested(multi,both)),
  verify("fleet-reserved",requested(grouped,["reserve"])),verify("line-gauged",gauge.review.next),
  verify("lab",explore(lab)),verify("lab-tracked",tracked),verify("lab-rotating",balanced.next),
  verify("fleet",explore(fleet)),verify("fleet-coordinated",coordinated.next),
  verify("lab-terminal",finite(false)),verify("lab-missing",finite(true)),
  verify("line",raw),verify("line-safe-only",propose(press,raw).next),
  verify("line-return",policy.next),verify("line-shorter",fast.next),
  verify("drive",unsafe),verify("drive-interlocked",safe),verify("research",explore(assemble(example("research")))),
  verify("case",controller()),verify("loop",controller(true)),verify("deadlock",controller(false,true))
];
console.log(JSON.stringify({tool:"TLA+ 1.8.0",digest,models},null,2));
