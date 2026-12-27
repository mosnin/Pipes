// Evaluate every single-event counter that separates the measured visits.
// Fixed synthetic models only. No external storage or model calls.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const studio=id=>load("@/domain/studio/"+id);
const {example}=studio("examples");
const {assemble}=studio("assemble");
const {explore}=studio("states");
const {matches}=studio("protocol");
const {eligible,trackCycle,trackEvent,tracker,serviceBounds}=studio("service-cycle");
const {progressExercise,progressBounds,proposeProgress}=studio("progress-review");
const {memoryPlan}=studio("memory-plan");
const {collectRequests}=studio("requirements");

// Recompute the worst wait from the final machine graph alone. Depth-first
// longest paths on a graph cut at each goal. A back edge is starvation.
function distances(g,rule) {
  const lengths=[];
  const visiting=new Set();
  function D(i) {
    if(lengths[i]!==undefined) return lengths[i];
    const state=g.nodes[i];
    if(matches(state.state,rule.when)) return lengths[i]=0;
    assert(state.out.length && !visiting.has(i));
    visiting.add(i);
    const n=1+Math.max(...state.out.map(e=>D(e.to)));
    visiting.delete(i);
    return lengths[i]=n;
  }
  const first=D(0);
  let gap=0;
  for(const [i,node] of g.nodes.entries()) if(!D(i)) for(const e of node.out) gap=Math.max(gap,1+D(e.to));
  return [first,gap];
}

// Test both longer bursts and changes in the competing team. None of
// these new commands can influence the selection of the supervisor.
function challenges(book) {
  const solo=book.scenarios.find(s=>s.id==="solo");
  const specs=[["ten",10,"east"],["twelve",12,"east"],["mirror",9,"west"]];
  const checks=specs.map(([id,count,side])=>({...solo,id,commands:Array.from({length:count},(_,n)=>{
    const team=["language","vision","planning"][n%3];
    return [{event:side+".grant_"+team,at:(n*9+1)/10,expect:"fire"},
      {event:side+"."+team+".score",at:(n*9+6)/10,expect:"fire"},
      {event:side+".return_"+team,at:(n*9+8)/10,expect:"fire"}];
  }).flat()}));
  const test={...book,scenarios:checks};
  return checks.map(s=>progressExercise(test,s.id));
}
const source=assemble(example("fleet")), goals=eligible(explore(source)).map(g=>g.id);
const orders={grouped:goals,alternate:[...goals].sort((a,b)=>goals.indexOf(a)%3-goals.indexOf(b)%3)};
const status={unmodified:0,smaller:0,accepted:0,checkedScenarios:0,gaps:0};
const fresh={ten:0,twelve:0,mirror:0};
const details=[],records=createHash("sha256");
for(const [order,cycle] of Object.entries(orders)) {
  const {a,id}=trackCycle(source,cycle),base=explore(a);
  for(const preference of ["direct","preserve"]) for(const required of [["solo"],["handover","solo"],["west","solo"],["handover","west","solo"]]) {
    const r=collectRequests(a,base,required);
    const plan=memoryPlan(base,id,r);
    assert.equal(plan.minimum,3);
    assert.equal(plan.proposals.length,18);
    assert.equal(proposeProgress(a,base,id,preference,source,required).review.status,"impossible");
    status.unmodified++;
    const groups={};
    for(const spec of plan.proposals) {
      const smaller=trackEvent(a,{...spec,values:spec.values-1});
      const impossible=proposeProgress(smaller,explore(smaller),id,preference,source,required);
      assert.equal(impossible.review.status,"impossible");
      status.smaller++;
      const counted=trackEvent(a,spec),g=explore(counted);
      const {review:p,contract}=proposeProgress(counted,g,id,preference,source,required);
      assert.equal(p.status,"ready",JSON.stringify({order,preference,required,spec,reason:p.reason}));
      assert(p.next.ok && contract.ok && contract.checks.every(t=>t.ok));
      status.accepted++;
      status.checkedScenarios+=contract.checks.length;
      const b=progressBounds(p),bounds=serviceBounds(g,p,tracker(g,id));
      for(const t of [{rule:id,first:b.first,returnWithin:b.returnWithin},...bounds]) {
        const rule=p.next.network.rules.find(f=>f.id===t.rule);
        assert.deepEqual(distances(p.next,rule),[t.first,t.returnWithin]);
        status.gaps++;
      }
      const tests=challenges(p.book);
      for(const t of tests) if(t.ok) fresh[t.id]++;
      assert(!tests[1].ok);
      records.update(JSON.stringify([order,preference,required,spec,b,bounds,tests]));
      if(required.length!==3) continue;
      const group=groups[spec.mode]??=[];
      group.push({event:spec.event,values:spec.values,first:b.first,round:b.returnWithin,
        gap:Math.max(...bounds.map(t=>t.returnWithin)),guards:b.guards,reachable:b.reachable,external:b.external});
    }
    for(const [mode,results] of Object.entries(groups)) {
      const keys=["first","round","gap","guards","reachable","external"];
      const ranges=Object.fromEntries(keys.map(k=>[k,[Math.min(...results.map(t=>t[k])),Math.max(...results.map(t=>t[k]))]]));
      details.push({order,preference,mode,ranges,selected:results[0]});
    }
    console.error(status.accepted,"of 288 counted designs");
  }
}
assert.equal(status.accepted,288);
assert.equal(status.smaller,288);
// Promote the three misses into explicit requirements, then hold out a
// different family. In six serial batches the site can vary independently
// on each grant. Each site retains its own language/vision/planning order.
function serial(book) {
  const commands=[],base=book.scenarios.find(s=>s.id==="solo");
  for(let mask=0;mask<64;mask++) {
    const seen={east:0,west:0},turns=[];
    for(let k=0;k<6;k++) {
      const site=mask&(1<<k) ? "east" : "west";
      const team=["language","vision","planning"][seen[site]++%3];
      turns.push({event:site+".grant_"+team,at:(10*k+1)/10,expect:"fire"},
        {event:site+"."+team+".score",at:(10*k+6)/10,expect:"fire"},
        {event:site+".return_"+team,at:(10*k+8)/10,expect:"fire"});
    }
    commands.push({...base,id:"s"+mask,commands:turns});
  }
  return commands;
}
const {compareCounters}=studio("compare-counters");
const {certificate}=studio("progress-review");
const peak=assemble(example("bursts"));
const required=["handover","west","solo","ten","twelve","mirror"];
const trials=serial(peak.book);
const reruns=[];
for(const [order,cycle] of Object.entries(orders)) {
  const {a,id}=trackCycle(peak,cycle),base=explore(a);
  const plan=memoryPlan(base,id,collectRequests(a,base,required));
  assert.equal(plan.minimum,4);
  for(const preference of ["direct","preserve"]) {
    const choices=compareCounters(peak,plan,{cycle,rule:id,preference,required});
    assert.equal(choices.length,4);
    for(const {counter,met,states,first,returnWithin,longestGap,guards} of choices) {
      assert.equal(met,true);
      const variant=trackEvent(a,counter),g=explore(variant);
      const {review:p,contract}=proposeProgress(variant,g,id,preference,peak,required);
      assert.equal(p.status,"ready");
      const proof=certificate(variant,g,p,undefined,peak,contract);
      assert.equal(proof.memory.minimum,4);
      assert.equal(proof.contract.attempts,156);
      for(const t of [{rule:id,first,returnWithin},...proof.services]) {
        assert.deepEqual(distances(p.next,p.next.network.rules.find(r=>r.id===t.rule)),[t.first,t.returnWithin]);
      }
      const fresh=trials.map(t=>progressExercise({...p.book,scenarios:[t]},t.id));
      const accepted=fresh.filter(t=>t.ok).map(t=>t.id);
      records.update(JSON.stringify([order,preference,counter,proof.memory,proof.services,contract,fresh]));
      reruns.push({order,preference,counter,states,guards,first,returnWithin,longestGap,accepted:accepted.length,
        passed:accepted,missed:fresh.reduce((s,t)=>s+t.missed,0)});
    }
  }
}
assert.equal(reruns.length,16);
const redesign={scope:"Six required shifts and 64 previously unused serial shifts per candidate. Each shift has six grants, scores and returns. A set bit in the shift number selects east for that grant, least significant bit first.",
  required,attempts:156,lowerBound:4,designs:reruns.length,checks:reruns.length*trials.length,passed:reruns.reduce((n,t)=>n+t.accepted,0),results:reruns};

console.log(JSON.stringify({scope:"Synthetic two-site fleet. Two cycle orders, two policies, four requirement sets, nine event choices, two overflow modes. Ranges cover the three-scenario requirement only. Fresh counts report passes.",status,fresh,details,redesign,records:records.digest("hex")},null,2));
