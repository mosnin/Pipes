import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { blank, example } from "@/domain/studio/examples";
import { editDefinition } from "@/domain/studio/editing";
import { protocolSchema, scenarioSchema } from "@/domain/studio/format";
import { evaluate } from "@/domain/studio/evaluate";
import { explore, transitions } from "@/domain/studio/states";
import { progress, replayPartition, retains } from "@/domain/studio/progress";
import { matches } from "@/domain/studio/protocol";
import { certificate, progressDraft, progressTrial } from "@/domain/studio/progress-review";
import { assess, dueAt, eligible, preservesSource, serviceBounds, serviceTrace, stagedCycle, trackCycle, tracker } from "@/domain/studio/service-cycle";
import { machineDiagram, tla } from "@/domain/studio/state-export";
import { stateInspection } from "@/domain/studio/state-agent";

const lab=["language.served","vision.served","planning.served"];
const fleet=lab.flatMap(k=>["east."+k,"west."+k]);
function model(name="lab",cycle=lab) {
  const base=assemble(example(name)), {a,id}=trackCycle(base,cycle), g=explore(a);
  const p=assess(a,g,id,"preserve",base);
  if(!("projection" in p)) throw Error(p.reason);
  return {base,a,id,g,p,r:tracker(g,id)!};
}
function finite(missing:boolean) {
  const src=blank("Completion");
  src.definitions[0].protocol=protocolSchema.parse({
    initial:"start",states:[{id:"start",name:"Start"},{id:"end",name:"End",terminal:true}],
    transitions:[{from:"start",to:"end",on:"finish"}],
    rules:["alpha","beta"].map(id=>({id,kind:"reach",name:id,when:[{state:missing && id==="alpha"?"start":"end"}]}))
  });
  return assemble(src);
}

describe("Repeated service across systems",()=>{
  it("finds the finite memory needed when every handback restores the same state",()=>{
    const {base,a,id,g,p,r}=model();
    const h=explore(base);
    expect(eligible(h).map(r=>r.id)).toEqual(lab);
    expect(h.nodes).toHaveLength(7);
    for(const goal of lab) expect(progress(base,h,goal).status).toBe("conflict");
    // Every memoryless subset at free either deadlocks or admits a path
    // that chooses one of its retained grants forever.
    for(let keep=0;keep<8;keep++) {
      const candidate=structuredClone(base.book);
      candidate.definitions[0].protocol!.blocks=lab.flatMap((key,i)=>keep&(1<<i)?[]:[{
        event:"grant_"+key.split(".")[0],when:[{path:"",state:"free"}]
      }]);
      const check=explore(assemble(candidate));
      expect(check.ok).toBe(false);
      if(!keep) expect(check.deadlocks).toEqual([0]);
      else expect(check.findings.filter(f=>f.verdict==="fail")).toHaveLength(keep===1||keep===2||keep===4?2:3);
    }
    expect(g.nodes).toHaveLength(19);
    expect(p.next.nodes).toHaveLength(9);
    expect(p.projection).toMatchObject({external:6,cuts:6,returns:9});
    expect(p.blocks).toHaveLength(6);
    expect(p.next.ok).toBe(true);
    expect(p.status).toBe("ready");
    const seen=new Set<string>();
    for(const i of p.projection.reachable) if(g.nodes[i].state[0]===0) {
      const due=dueAt(r,g.nodes[i].state);
      seen.add(due.due);
      const kept=g.nodes[i].out.filter(e=>retains(p.game,e));
      expect(kept.map(e=>g.network.actions[e.action].id)).toEqual(["grant_"+due.due.split(".")[0]]);
    }
    expect([...seen]).toEqual(lab);
    expect(serviceBounds(g,p,r).map(t=>[t.first,t.returnWithin])).toEqual([[2,9],[5,9],[8,9]]);
    for(const goal of r.goals) {
      const path=serviceTrace(g,p,r,goal.id);
      expect(path.start).toBe(path.end);
      expect(path.moves).toHaveLength(9);
      expect(matches(g.nodes[path.start].state,goal.when)).toBe(true);
      for(const e of path.moves.slice(0,-1)) expect(matches(g.nodes[e.to].state,goal.when)).toBe(false);
    }
    expect(serviceTrace(g,p,r,lab[2],0).moves).toHaveLength(8);
    const report=certificate(a,g,p,"two_rounds",base);
    expect(report).toMatchObject({format:"fabric1.progress.v2",source:base.book,cycle:lab,candidate:p.book,
      trial:{before:{missed:15},after:{ok:true,blocked:2,missed:0,fired:18,pool:{peak:1}}}});
    expect(a.root.definition.protocol!.blocks).toEqual([]);
    expect(base.root.definition.protocol!.rotation).toBeUndefined();
    const applied=assemble(progressDraft(p,"two_rounds"));
    expect(assess(applied,explore(applied),id).status).toBe("satisfied");
    const result=evaluate(applied,{},false,false,"two_rounds");
    expect(result.readings.map(r=>Math.round(r.value))).toEqual([32,16,10,6]);
  });

  it("includes nested observers in the source comparison and preserves external events",()=>{
    const {base,g,id,r,p}=model("fleet",fleet);
    expect(explore(base).nodes).toHaveLength(81);
    expect(explore(base).findings.filter(f=>f.verdict==="fail")).toHaveLength(8);
    expect(g.nodes).toHaveLength(446);
    expect(p.next.nodes).toHaveLength(72);
    expect(p.projection.external).toBe(90);
    expect(p.next.findings).toHaveLength(15);
    expect(p.next.ok).toBe(true);
    expect(preservesSource(base,g,id)).toBe(true);
    expect(serviceBounds(g,p,r).map(b=>[b.first,b.returnWithin])).toEqual([[2,19],[5,28],[8,19],[11,28],[14,19],[23,30]]);
    const watched=tracker(g,"east.service_cycle")!, other=tracker(g,"west.service_cycle")!;
    for(const e of g.edges) {
      const action=g.network.actions[e.action];
      const local=action.id.startsWith("east.") ? watched : other;
      const passive=local===watched?other:watched;
      expect(g.nodes[e.from].state[passive.index]).toBe(g.nodes[e.to].state[passive.index]);
      expect(action.rotations?.map(w=>w.id).sort()).toEqual([local.id,id].sort());
      if(action.external) expect(retains(p.game,e)).toBe(true);
    }
    const replay=evaluate(assemble(progressDraft(p,"handover")),{},false,false,"handover");
    expect(replay.events).toMatchObject({ok:true,fired:18,blocked:0});
    expect(replay.demands[0]).toMatchObject({peak:2,limit:2,engine:"pion-wasm"});
    expect(replay.readings.find(r=>r.variable==="cases")!.value).toBeCloseTo(33);
    const first=g.nodes[0].out[0];
    const changes=transitions(g,first);
    expect(changes.some(m=>m.path==="east.service_cycle")).toBe(true);
    expect(changes.some(m=>m.path==="west.service_cycle")).toBe(false);
    const before=g.nodes[first.to].state;
    before[other.index]=1;
    expect(preservesSource(base,g,id)).toBe(false);
    before[other.index]=0;
    g.network.actions[first.action].external=true;
    expect(preservesSource(base,g,id)).toBe(false);
  });

  it("distinguishes response guarantees from capacity, sample commands and other obligations",()=>{
    const {base,g,p,r,a}=model("fleet",eligible(explore(assemble(example("fleet")))).map(t=>t.id));
    expect(p.status).toBe("ready");
    expect(p.next.ok).toBe(true);
    expect(serviceBounds(g,p,r).map(b=>b.returnWithin)).toEqual([19,19,19,34,34,30]);
    const trial=progressTrial(base,p,"handover");
    expect(trial.after).toMatchObject({ok:false,firstMiss:"west.grant_language",missed:9});
    expect(certificate(a,g,p,"handover",base).candidate).toBeUndefined();
    expect(()=>progressDraft(p,"handover")).toThrow(/missed/i);
    const pair=model("fleet",fleet.slice(0,2));
    expect(pair.p.status).toBe("conflict");
    expect(()=>progressDraft(pair.p)).toThrow();
    const constrained=example("fleet");
    constrained.pools![0].limit=1;
    const blocked=stateInspection(assemble(constrained),{view:"progress",cycle:fleet,exercise:"handover"});
    expect(blocked).toMatchObject({canApply:false,scenario:{after:{ok:false,issue:"Insufficient capacity in accelerator"}}});
  });

  it("keeps terminal semantics even when a last action visits the final missing goal",()=>{
    for(const missing of [true,false]) {
      const base=finite(missing);
      const {a,id}=trackCycle(base,["alpha","beta"]), g=explore(a);
      const p=assess(a,g,id,"direct",base);
      expect(g.terminals).toEqual([1]);
      const r=tracker(g,id)!;
      expect(g.nodes[0].state[r.index]).toBe(missing?1:0);
      expect(g.nodes[1].state[r.index]).toBe(missing?0:2);
      expect(p.status).toBe(missing?"impossible":"ready");
      if(p.status==="unknown") throw Error();
      const replay=stagedCycle(a,replayPartition(a,g,id,"direct",p.game.rank,p.game.removed));
      expect(replay.status).toBe(p.status);
      if(!missing && "projection" in p) {
        expect(p.blocks).toEqual([]);
        expect(p.book).toEqual(a.book);
        expect(serviceBounds(g,p,r).map(x=>[x.first,x.returnWithin])).toEqual([[1,undefined],[1,undefined]]);
        expect(serviceTrace(g,p,r,"alpha",1)).toMatchObject({stop:"terminal",moves:[]});
      }
    }
  });

  it("uses post-event observations, promoted positive rules and a read-only register",()=>{
    const b=blank("Combined event");
    const spec=protocolSchema.parse({
      initial:"hold",states:[{id:"hold",name:"Hold"},{id:"commit",name:"Committed"}],
      transitions:[{from:"hold",to:"commit",on:"apply",external:true},{from:"commit",to:"hold",on:"finish"}],
      rules:[{id:"closed",kind:"recover",name:"Closed",when:[{state:"hold"}]},
        {id:"service_cycle",kind:"eventually",name:"Apply",after:[{state:"hold"}],when:[{state:"commit"}]}]
    });
    const base=assemble(editDefinition(assemble(b),"",[{op:"protocol",value:spec}]));
    const {a,id}=trackCycle(base,["closed","service_cycle"]), g=explore(a),r=tracker(g,id)!;
    expect(id).toBe("service_cycle_2");
    expect(eligible(g)).toHaveLength(2);
    expect(g.findings).toHaveLength(5);
    expect(g.nodes[0].state[r.index]).toBe(1);
    expect(g.nodes[1].state[r.index]).toBe(2);
    expect(assess(a,g,id,"preserve",base).status).toBe("ready");
    expect(machineDiagram(g.network,r.index)).toContain("S1 --> S2 : service_cycle");
    const out=tla(g.network);
    expect(out.module).toContain("Round1(m[2], plant)");
    expect(out.temporal).toContain("PROPERTY Progress4");
    expect(()=>trackCycle(a,["closed","service_cycle"])).toThrow(/already/);
    const invalid=structuredClone(a.book);
    invalid.definitions[0].protocol!.rules[0].when=[{path:id,state:"complete"}];
    expect(()=>assemble(invalid)).toThrow(/only condition/);
    const wired=structuredClone(a.book);
    wired.definitions[0].protocol!.transitions[0].when=[{path:id,state:"complete"}];
    expect(()=>assemble(wired)).toThrow(/only condition/);
    const block=structuredClone(a.book);
    block.definitions[0].protocol!.blocks=[{event:"apply",when:[{path:id,state:"wait_1"}]}];
    expect(()=>assemble(block)).toThrow(/external/);
    const coupled=example("lab");
    coupled.scenarios=[scenarioSchema.parse({id:"replay",name:"Replay",commands:[],
      couplings:[{machine:"tracking",state:"complete",parameter:"vision.runner.busy",value:1}]})];
    coupled.definitions[0].protocol!.rotation={id:"tracking",goals:lab};
    expect(()=>assemble(coupled)).toThrow(/passive/i);
  });

  it("refuses to assume the environment eventually cooperates",()=>{
    const b=example("lab");
    b.definitions.find(x=>x.id==="runner")!.protocol!.transitions.push({
      from:"running",on:"stall",to:"running",external:true
    });
    const base=assemble(b);
    expect(stateInspection(base,{cycle:lab,view:"progress"})).toMatchObject({status:"impossible",canApply:false});
    expect(stateInspection(base,{cycle:lab,view:"progress_trace"})).toMatchObject({stop:"cycle"});
    expect(()=>stateInspection(base,{cycle:lab,view:"progress_trace",recipient:lab[0]})).toThrow(/verified/);
  });

  it("handles a sixteen-goal source at the limit, early exits, aliasing and incomplete searches",()=>{
    const b=blank("Continuous contract");
    const names=Array.from({length:16},(_,i)=>"g"+i);
    b.definitions[0].protocol=protocolSchema.parse({
      initial:"available",states:[{id:"available",name:"Available"}],
      transitions:[{from:"available",to:"available",on:"observe",external:true}],
      rules:names.map(id=>({id,name:id,kind:"reach",when:[{state:"available"}]}))
    });
    const base=assemble(b),{a,id}=trackCycle(base,names),g=explore(a),r=tracker(g,id)!;
    expect(dueAt(r,g.nodes[0].state)).toEqual({round:true,due:"g0"});
    const p=assess(a,g,id,"preserve",base);
    if(!("projection" in p)) throw Error("No policy");
    expect(serviceBounds(g,p,r).every(b=>b.first===0 && b.returnWithin===1)).toBe(true);
    expect(()=>trackCycle(base,[...names,"g17"])).toThrow();
    expect(()=>trackCycle(base,["g1"])).toThrow();
    expect(()=>trackCycle(base,["g1","g1"])).toThrow(/distinct/);
    expect(()=>trackCycle(base,["g1","absent"])).toThrow(/positive/);
    const original=assemble(example("lab"));
    expect(()=>trackCycle(original,[lab[0],"lease_vision"])).toThrow(/positive/);
    const malformed=structuredClone(original.book);
    malformed.definitions[0].protocol!.rotation={goals:lab,id:"vision"};
    expect(()=>assemble(malformed)).toThrow(/unique/);
    const {a:tracked,id:key}=trackCycle(original,lab);
    const partial=explore(tracked,2);
    expect(preservesSource(original,partial,key)).toBe(false);
    expect(assess(tracked,partial,key,"direct",original).status).toBe("unknown");
    expect(stateInspection(original,{view:"progress",cycle:lab,maxStates:2})).toMatchObject({status:"unknown"});
    const at=stateInspection(original,{view:"state",cycle:lab,events:["grant_language","language.score"]});
    expect(at).toMatchObject({items:expect.arrayContaining([["service_cycle","wait_2"]])});
  });
});
