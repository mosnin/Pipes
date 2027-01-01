import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { editDefinition } from "@/domain/studio/editing";
import { balance, example } from "@/domain/studio/examples";
import { evaluate } from "@/domain/studio/evaluate";
import { eventCounter, scenarioSchema, type EventCounter } from "@/domain/studio/format";
import { countAfter } from "@/domain/studio/counter";
import { memoryPlan } from "@/domain/studio/memory-plan";
import { collectRequests } from "@/domain/studio/requirements";
import { advance, enabled, participants } from "@/domain/studio/protocol";
import { certificate, progressDraft, proposeProgress } from "@/domain/studio/progress-review";
import { eligible, preservesSource, trackCycle, trackEvent } from "@/domain/studio/service-cycle";
import { explore, transitions } from "@/domain/studio/states";
import { stateInspection } from "@/domain/studio/state-agent";
import { machineDiagram, tla } from "@/domain/studio/state-export";

const required=["handover","west","solo"];
const wrap:EventCounter={event:"east.grant_language",values:3,mode:"wrap"};
const cap:EventCounter={event:wrap.event,values:4,mode:"saturate"};
function fleet() {
  const source=assemble(example("fleet"));
  const cycle=eligible(explore(source)).map(r=>r.id);
  return {source,cycle,...trackCycle(source,cycle)};
}
function pulses(times:number,refuse=false,terminal=true) {
  const b=editDefinition(assemble(balance("Bench")),"",[{op:"protocol",value:{
    states:[{id:"run",name:"Running"},{id:"end",name:"Finished",terminal}],
    initial:"run",transitions:[{from:"run",to:"run",on:"pulse"},{from:"run",to:"end",on:"finish"},
      ...(!terminal ? [{from:"end",to:"run",on:"reset",external:true}] : [])],
    rules:[{id:"done",name:"Done",kind:"recur",when:[{state:"end"}]}]
  }}]);
  b.scenarios=[scenarioSchema.parse({id:"count",name:"Repeat",period:.2,
    commands:[...Array.from({length:times},(_,i)=>({event:"pulse",at:i*.2})),
      ...(refuse ? [{event:"pulse",at:times*.2,expect:"block"}] : []),{event:"finish",at:(times+1)*.2}]})];
  return assemble(b);
}

describe("finite event memory",()=>{
  it("explains why two values cannot distinguish three visits to the same unserved state",()=>{
    const {a,id,source,cycle}=fleet();
    const g=explore(a), r=collectRequests(a,g,required);
    const plan=memoryPlan(g,id,r)!;
    expect(plan).toMatchObject({minimum:3,scenario:"solo",visits:[
      {at:9,state:45},{at:18,state:45},{at:27,state:45}
    ]});
    expect(plan.proposals).toContainEqual(wrap);
    expect(plan.proposals).toContainEqual(cap);
    expect(memoryPlan(g,id,collectRequests(a,g,["handover","west"]))).toBeUndefined();
    for(const candidate of [{...wrap,values:2},{...cap,values:3},{...wrap,event:"west.grant_language"}]) {
      const t=trackEvent(a,candidate);
      const {review}=proposeProgress(t,explore(t),id,"direct",source,required);
      expect(review.status).toBe("impossible");
      expect(()=>progressDraft(review)).toThrow();
    }
    expect(stateInspection(source,{cycle,view:"progress_memory",required,preference:"direct",limit:2})).toMatchObject({
      status:"impossible",repeated:true,minimum:3,total:3,next:2,
      designs:[{counter:wrap,met:true,first:44,returnWithin:52,longestGap:44,guards:21,states:463},
        {counter:cap,met:true,first:44,returnWithin:28,longestGap:36,guards:21,states:426}]
    });
    expect(stateInspection(source,{cycle,view:"progress_memory",required,preference:"direct",counter:cap,offset:2})).toMatchObject({
      status:"ready",minimum:3,items:[{at:27,value:3}]
    });
    expect(stateInspection(source,{cycle,view:"progress_memory",required,exercise:"reserve"})).toMatchObject({
      designs:[{status:"hold",met:false},{status:"hold",met:false}]
    });
  });

  it("checks every repeated group before recommending a count, including loops away from the displayed visits",()=>{
    const {source,cycle}=fleet();
    const order=[...cycle].sort((a,b)=>cycle.indexOf(a)%3-cycle.indexOf(b)%3);
    const {a,id}=trackCycle(source,order),g=explore(a);
    const plan=memoryPlan(g,id,collectRequests(a,g,["solo"]))!;
    expect(plan.visits.map(v=>v.at)).toEqual([3,12,21]);
    const short:EventCounter={event:"east.grant_vision",mode:"saturate",values:3};
    expect(plan.proposals).not.toContainEqual(short);
    expect(plan.proposals).toContainEqual({...short,values:4});
    const proposed=trackEvent(a,short);
    const counted=explore(proposed);
    const r=collectRequests(proposed,counted,["solo"]);
    expect(new Set(plan.visits.map(v=>r.rows[v.at-1].to)).size).toBe(3);
    expect(memoryPlan(counted,id,r)?.minimum).toBe(2);
    expect(proposeProgress(proposed,counted,id,"direct",source,["solo"]).review.status).toBe("impossible");
  });

  it.each([wrap,cap])("rechecks the chosen $mode design and preserves every command, external edge and inner tracker",counter=>{
    const {a:ordered,id,source,cycle}=fleet();
    const a=trackEvent(ordered,counter),g=explore(a);
    expect(preservesSource(source,g,id)).toBe(true);
    const {review:p,contract}=proposeProgress(a,g,id,"direct",source,required);
    if(p.status!=="ready" || !p.book) throw Error("Missing counter policy.");
    expect(p.next.ok).toBe(true);
    expect(contract).toMatchObject({ok:true,attempts:63,checks:[
      {fired:18,missed:0},{fired:18,missed:0},{fired:27,missed:0}
    ]});
    expect(certificate(a,g,p,undefined,source,contract)).toMatchObject({
      format:"fabric1.progress.v4",source:source.book,counter,cycle,
      memory:{scenario:"solo",minimum:3,visits:[{at:9},{at:18},{at:27}]},candidate:p.book
    });
    expect(()=>progressDraft(p,"reserve",contract)).toThrow(/missed/);
    expect(()=>progressDraft(p)).toThrow(/required/);
    const applied=assemble(progressDraft(p,"solo",contract));
    const run=evaluate(applied,{},false,false,"solo").events!;
    expect(run.final.event_count).toBe(counter.mode==="wrap" ? "count_0" : "count_3");
    expect(run.ok).toBe(true);
    const index=g.network.regions.find(r=>r.counter)!.index;
    const e=g.nodes[0].out.find(s=>g.network.actions[s.action].id===counter.event)!;
    g.nodes[e.to].state[index]=0;
    expect(preservesSource(source,g,id)).toBe(false);
    expect(()=>trackEvent(applied,wrap)).toThrow(/already/);
    expect(source.root.definition.protocol?.counter).toBeUndefined();
  });

  it("counts one atomic transfer at the parent, each paired cell and each inner fixture",()=>{
    const b=example("line");
    for(const d of b.definitions) {
      const event=d.id==="line" ? "transfer" : d.id==="cell" ? "handoff" : d.id==="fixture" ? "eject" : undefined;
      if(event) d.protocol!.counter={id:"meter",event,mode:"wrap",values:3};
    }
    const a=assemble(b),n=a.network!;
    const action=n.actions.find(e=>e.id==="transfer")!;
    expect(action.counters).toHaveLength(5);
    expect(new Set(participants(action)).size).toBe(9);
    const unprotected=evaluate(a,{},false,false,"two_pairs").events!;
    const baseline=evaluate(assemble(example("line")),{},false,false,"two_pairs").events!;
    expect(unprotected.ok).toBe(false);
    expect(unprotected.attempts).toEqual(baseline.attempts);
    const {review,contract}=proposeProgress(a,explore(a),"pair","direct",undefined,["two_pairs"]);
    const safe=assemble(progressDraft(review,"two_pairs",contract));
    const report=evaluate(safe,{},false,false,"two_pairs").events!;
    expect(report).toMatchObject({ok:true,fired:22,blocked:2});
    for(const key of ["","left.","right.","left.fixture.","right.fixture."])
      expect(report.final[key+"meter"]).toBe("count_2");
    const g=explore(a);
    const edge=g.edges.find(e=>n.actions[e.action]===action)!;
    expect(transitions(g,edge).filter(q=>q.path.endsWith("meter"))).toHaveLength(5);
    const vector=g.nodes[edge.from].state;
    expect(enabled(vector,action)).toBe(true);
    expect(advance(vector,action)).toEqual(g.nodes[edge.to].state);
    const index=n.regions.find(r=>r.path==="left.fixture.meter")!.index;
    expect(machineDiagram(n,index)).toContain("S2 --> S0 : left.fixture.eject");
    expect(tla(n).module).toContain("IF @ = 2 THEN 0 ELSE @ + 1");
  });

  it("computes the sharp lower bound for finite bursts with 1–31 repeated actions under both update modes",()=>{
    for(let n=1;n<=31;n++) {
      const original=pulses(n),g=explore(original);
      const requests=collectRequests(original,g,["count"]);
      const witness=memoryPlan(g,"done",requests)!;
      expect(witness.minimum).toBe(n+1);
      expect(witness.proposals).toHaveLength(2);
      for(const counter of witness.proposals) {
        expect(counter).toMatchObject({event:"pulse",values:n+1});
        const a=trackEvent(original,counter),expanded=explore(a);
        const {review,contract}=proposeProgress(a,expanded,"done","direct",original,["count"]);
        expect(review.status).toBe("ready");
        expect(contract?.ok).toBe(true);
        const result=explore(assemble(progressDraft(review,undefined,contract)));
        expect(result.ok).toBe(true);
        expect(result.terminals.length).toBeGreaterThan(0);
        if(n>1) {
          const shorter=trackEvent(original,{...counter,values:n});
          expect(proposeProgress(shorter,explore(shorter),"done","direct",original,["count"]).review.status).toBe("impossible");
        }
      }
    }
    const large=pulses(32),g=explore(large);
    expect(memoryPlan(g,"done",collectRequests(large,g,["count"]))).toMatchObject({minimum:33,proposals:[]});
  },20000);

  it("keeps blocked attempts still, even when the next event is enabled",()=>{
    const original=pulses(2,true);
    expect(()=>collectRequests(original,explore(original),["count"])).toThrow(/opposite/);
    const a=trackEvent(original,{...wrap,event:"pulse"});
    const g=explore(a),{review,contract,requests}=proposeProgress(a,g,"done","direct",original,["count"]);
    expect(requests?.rows.map(r=>r.decision)).toEqual(["keep","keep","cut","keep"]);
    expect(contract?.checks?.[0]).toMatchObject({blocked:1,fired:3,ok:true});
    const replay=evaluate(assemble(progressDraft(review,undefined,contract)),{},false,false,"count");
    expect(replay.events?.final.event_count).toBe("count_2");
    const index=g.network.regions.find(r=>r.counter)!.index;
    expect(memoryPlan(g,"done",requests!,index)?.minimum).toBe(3);
    expect(memoryPlan(g,"done",requests!)).toBeUndefined();
  });

  it("separates visits across a checkpoint or two different schedules",()=>{
    const src=pulses(0,false,false), b=structuredClone(src.book);
    const spec=b.scenarios![0];
    spec.commands=[{event:"finish",at:0,expect:"fire"},{event:"reset",at:.2,expect:"fire"},{event:"finish",at:.4,expect:"fire"}];
    b.scenarios!.push({...spec,id:"other"});
    const a=assemble(b),g=explore(a);
    expect(memoryPlan(g,"done",collectRequests(a,g,["count","other"]))).toBeUndefined();
  });

  it("rejects hidden events, conflicting names and oversized counter declarations",()=>{
    const b=example("line"),a=assemble(b);
    for(const bad of [1,1.5,33,NaN,Infinity]) expect(eventCounter.safeParse({...cap,values:bad}).success).toBe(false);
    expect(countAfter(wrap,2)).toBe(0);
    expect(countAfter(cap,3)).toBe(3);
    expect(()=>trackEvent(a,{...wrap,event:"left.handoff"})).toThrow(/exposed event/);
    const line=b.definitions.find(d=>d.id==="line")!.protocol!;
    line.counter={...wrap,id:"left",event:"transfer"};
    expect(()=>assemble(b)).toThrow(/unique/);
    line.counter.id="meter";
    line.rules[0].when=[{path:"meter",state:"count_1"}];
    expect(()=>assemble(b)).toThrow(/only condition/);
    line.rules[0].when=[{path:"left.ram",state:"home"}];
    b.scenarios![0].couplings[0]={...b.scenarios![0].couplings[0],machine:"meter",state:"count_0"};
    expect(()=>assemble(b)).toThrow(/counter cannot/);
    expect(()=>stateInspection(a,{view:"progress_memory",rule:"pair"})).toThrow(/required/);
    expect(()=>stateInspection(a,{view:"summary",counter:cap})).toThrow(/progress view/);
  });
});

describe("shared and per-instance memory",()=>{
  const peak=[...required,"ten","twelve","mirror"];
  const shared:EventCounter={...cap,also:["west.grant_language"],values:5};
  const separate:EventCounter={event:"grant_language",definition:"lab",mode:"saturate",values:5};
  function demand() {
    const source=assemble(example("bursts"));
    const goals=eligible(explore(source)).map(r=>r.id);
    const cycle=[...goals].sort((a,b)=>goals.indexOf(a)%3-goals.indexOf(b)%3);
    return {source,cycle,...trackCycle(source,cycle)};
  }

  it("covers disjoint bursts and preserves the original two-site memory limit",()=>{
    const {source,cycle,a,id}=demand();
    const options={cycle,required:peak,preference:"direct" as const};
    const g=explore(a);
    const plan=memoryPlan(g,id,collectRequests(a,g,peak))!;
    expect(plan).toMatchObject({minimum:4,scenario:"ten"});
    expect(plan.proposals).toEqual([{...shared,values:4,mode:"wrap"},shared]);
    expect(stateInspection(source,{...options,view:"progress_memory"})).toMatchObject({
      designs:[{met:true,copies:1,counter:{mode:"wrap",values:4},states:473},
        {met:true,copies:1,counter:shared,first:53,returnWithin:37,longestGap:45,guards:12,states:398},
        {met:true,copies:2,counter:{definition:"lab",values:4},states:983},
        {met:true,copies:2,counter:separate,first:53,returnWithin:19,longestGap:24,guards:22,states:850}]
    });
    expect(stateInspection(source,{...options,counter:separate,view:"progress_memory",offset:1})).toMatchObject({
      status:"ready",order:["east","west"],minimum:4,items:[{at:12,value:[2,0]},{at:21,value:[3,0]},{at:30,value:[4,0]}]
    });
    const withLocal=trackEvent(a,separate),expanded=explore(withLocal);
    expect(expanded.nodes).toHaveLength(5960);
    expect(preservesSource(source,expanded,id)).toBe(true);
    const {review:p,contract}=proposeProgress(withLocal,expanded,id,"direct",source,peak);
    if(p.status!=="ready" || !p.book) throw Error("Missing design");
    expect(p.next.edges).toHaveLength(1372);
    expect(contract).toMatchObject({ok:true,attempts:156});
    const proof=certificate(withLocal,expanded,p,undefined,source,contract);
    expect(proof).toMatchObject({counter:separate,memory:{minimum:4,scenario:"ten"},format:"fabric1.progress.v4"});
    const result=assemble(progressDraft(p,undefined,contract));
    expect(result.root.definition.protocol?.counter).toBeUndefined();
    expect(result.scopes.get("east")!.definition.protocol?.counter).toMatchObject({event:"grant_language",values:5});
    expect(result.scopes.get("west")!.definition.protocol?.counter).toMatchObject({event:"grant_language",values:5});
    expect(evaluate(result,{},false,false,"mirror").events?.final).toMatchObject({
      "east.event_count":"count_0","west.event_count":"count_3"
    });
    expect(evaluate(result,{},false,false,"twelve").events?.final).toMatchObject({
      "east.event_count":"count_4","west.event_count":"count_0"
    });
  },30000);

  it("counts both local markers only once when an ancestor merges them into an atomic action",()=>{
    const b=example("line");
    const cell=b.definitions.find(d=>d.id==="cell")!;
    cell.protocol!.sync=cell.protocol!.sync.filter(s=>s.id!=="handoff");
    cell.protocol!.sync.push({id:"ejection",name:"Eject",members:["fixture.eject"]},{id:"reset",name:"Reset",members:["ram.reset"]});
    const line=b.definitions.find(d=>d.id==="line")!;
    line.protocol!.sync[0].members=["left.ejection","left.reset","right.ejection","right.reset"];
    const source=assemble(b);
    const a=trackEvent(source,{event:"ejection",also:["reset"],mode:"wrap",values:3,definition:"cell"});
    const g=explore(a),transfer=g.network.actions.find(e=>e.id==="transfer")!;
    expect(transfer.counters).toHaveLength(2);
    expect(preservesSource(source,g,"pair")).toBe(true);
    const first=g.edges.find(e=>g.network.actions[e.action]===transfer)!;
    expect(transitions(g,first).filter(s=>s.path.endsWith("event_count"))).toEqual([
      {path:"left.event_count",from:"count_0",to:"count_1"},{path:"right.event_count",from:"count_0",to:"count_1"}
    ]);
    const index=g.network.regions.find(t=>t.path==="right.event_count")!.index;
    g.nodes[first.to].state[index]=2;
    expect(preservesSource(source,g,"pair")).toBe(false);
  });

  it("rejects duplicate labels, hidden actions and ambiguous placements",()=>{
    const {source}=demand();
    expect(()=>trackEvent(source,{...separate,definition:"fleet"})).toThrow(/installed child/);
    expect(()=>trackEvent(source,{...separate,definition:"bad"})).toThrow(/installed child/);
    expect(()=>trackEvent(source,{...separate,event:"language.runner.begin"})).toThrow(/observable event/);
    expect(()=>trackEvent(source,{...shared,also:[shared.event]})).toThrow();
    expect(()=>trackEvent(source,{...shared,also:Array(8).fill("west.return_planning")})).toThrow();
  });
});
