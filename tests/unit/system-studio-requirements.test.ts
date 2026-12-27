import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { editDefinition } from "@/domain/studio/editing";
import { balance, example } from "@/domain/studio/examples";
import { scenarioSchema, type ScenarioInput } from "@/domain/studio/format";
import { evaluate } from "@/domain/studio/evaluate";
import { explore } from "@/domain/studio/states";
import { replayPartition, retains, validPartition, verifiesProjection } from "@/domain/studio/progress";
import { certificate, checkRequests, compareRequirements, progressDraft, proposeProgress } from "@/domain/studio/progress-review";
import { collectRequests, ScheduleConflict } from "@/domain/studio/requirements";
import { eligible, stagedCycle, trackCycle } from "@/domain/studio/service-cycle";
import { stateInspection } from "@/domain/studio/state-agent";

function compiled(required=["handover","west"],preference:"direct"|"preserve"="direct",alternate=false) {
  const source=assemble(example("fleet"));
  const keys=eligible(explore(source)).map(r=>r.id);
  const cycle=alternate ? [...keys].sort((a,b)=>keys.indexOf(a)%3-keys.indexOf(b)%3) : keys;
  const {a,id}=trackCycle(source,cycle);
  const g=explore(a);
  return {a,id,g,source,cycle,...proposeProgress(a,g,id,preference,source,required)};
}

function plant(commands:ScenarioInput["commands"]=[
  {event:"begin",when:{path:"level",op:"gte",threshold:20},expect:"observe"},
  {event:"again",after:{event:"begin",delay:.2},expect:"block"},
  {event:"finish",after:{event:"begin",delay:.4},expect:"fire"}
]) {
  const a=assemble(balance("Sensor"));
  const book=editDefinition(a,"",[{op:"protocol",value:{
    states:[{id:"idle",name:"Idle"},{id:"work",name:"Working"},{id:"end",name:"End",terminal:true}],initial:"idle",
    transitions:[{from:"idle",to:"work",on:"begin"},{from:"work",to:"work",on:"again"},
      {from:"work",to:"end",on:"finish",external:true}],
    rules:[{id:"done",name:"End reached",kind:"recur",when:[{state:"end"}]}]
  }}]);
  book.scenarios=[scenarioSchema.parse({id:"run",name:"Follow a sensor",period:.2,commands})];
  return assemble(book);
}

describe("synthesis from scenario requirements",()=>{
  it("repairs both shifts and reproduces the state and command proof without solving the game again",()=>{
    const {a,g,id,review:p,requests:req,contract,source}=compiled();
    if(p.status!=="ready" || !p.book || !req) throw Error("Missing candidate");
    expect(contract).toMatchObject({ids:["handover","west"],attempts:36,keep:12,cut:0,ok:true,
      checks:[{ok:true,fired:18,missed:0},{ok:true,fired:18,missed:0}]});
    expect(p.game.rank[0]).toBe(26);
    expect(p.projection.returns).toBe(28);
    expect(p.projection.reachable.size).toBe(107);
    expect(p.projection.external).toBe(136);
    expect(p.next.ok).toBe(true);
    const before=compareRequirements(a,g,p,req.ids,source);
    expect(before.runs?.map(r=>r.missed.length)).toEqual([9,9]);
    expect(before.bounds).toMatchObject({first:17,returnWithin:19});
    for(const r of req.rows) {
      expect(p.projection.reachable.has(r.state)).toBe(true);
      const step=g.nodes[r.state].out.find(t=>g.network.actions[t.action].id===r.event)!;
      expect(retains(p.game,step)).toBe(true);
      expect(g.network.actions[step.action].external).toBe(r.decision==="external");
    }
    const proof=certificate(a,g,p,undefined,source,contract);
    expect(proof.format).toBe("fabric1.progress.v3");
    const replay=replayPartition(a,g,id,"direct",Int32Array.from(proof.rank),Int32Array.from(proof.removed),req.terms);
    const checked=checkRequests(a,stagedCycle(a,replay),req);
    expect(checked.contract).toEqual(contract);
    expect(progressDraft(checked.review,undefined,checked.contract)).toEqual(p.book);
    expect(()=>progressDraft(p)).toThrow(/every required/);
    expect(()=>certificate(a,g,p,undefined,source)).toThrow(/required/);
    expect(verifiesProjection(g,p.game,explore(assemble(proof.candidate)))).toBe(true);
    expect(source.root.definition.protocol?.rotation).toBeUndefined();
  });

  it("changes the ranking when either shift can take the lead",()=>{
    for(const [pref,expected] of [["direct",[19,37,28]],["preserve",[31,49,40]]] as const) {
      const one=compiled(["handover"],pref,true),both=compiled(undefined,pref,true),group=compiled(undefined,pref);
      expect([one,both,group].map(({review:p})=>"projection" in p ? p.projection.returns : 0)).toEqual(expected);
      for(const r of [one,both,group]) expect(r.contract?.ok).toBe(true);
    }
  });

  it("reports opposite decisions at the exact product state and cannot save an additional failing shift",()=>{
    expect(()=>compiled(["handover","reserve"])).toThrow(ScheduleConflict);
    const {a,g,review:p,source,cycle,contract}=compiled();
    expect(stateInspection(source,{view:"progress",cycle,required:["handover","reserve"]})).toMatchObject({
      status:"inconsistent",current:{scenario:"reserve",command:0,state:0},prior:{scenario:"handover",command:0,state:0}
    });
    if(p.status!=="ready") throw Error("Missing candidate");
    const data=certificate(a,g,p,"reserve",source,contract);
    expect(data.trial?.after?.ok).toBe(false);
    expect(data.candidate).toBeUndefined();
    expect(()=>progressDraft(p,"reserve",contract)).toThrow();
    expect(compiled(["reserve"]).contract).toMatchObject({keep:6,cut:1,ok:true,checks:[{blocked:1,fired:18}]});
  });

  it("detects an infinite starvation trace induced by a finite burst, including a repeated external choice",()=>{
    const {a,g,review:p,requests:req,source,contract}=compiled(["solo"]);
    if(p.status!=="impossible" || !req) throw Error("Expected a losing game");
    expect(p.path.stop).toBe("cycle");
    expect(p.game.winning).toBe(0);
    for(const e of p.path.moves.slice(p.path.repeats)) {
      expect(g.network.actions[e.action].external || req.terms.keep.has(e)).toBe(true);
      expect(p.game.target[e.from]).toBe(0);
    }
    expect(validPartition(g,p.game.rule,p.game.rank,p.game.removed)).toBe(false);
    expect(certificate(a,g,p,undefined,source,contract).candidate).toBeUndefined();
    expect(()=>progressDraft(p)).toThrow();
  });

  it("keeps a repeated gauge and blocks a mid-stroke release at the exact request state",()=>{
    const a=assemble(example("line")),g=explore(a);
    const {review:p,contract,requests:req}=proposeProgress(a,g,"pair","direct",undefined,["two_pairs"]);
    expect(contract).toMatchObject({attempts:24,keep:8,cut:1,checks:[{ok:true,blocked:2,fired:22}]});
    if(p.status!=="ready" || !req) throw Error("Missing policy");
    expect(p.projection.returns).toBe(12);
    expect(p.game.rank[0]).toBe(10);
    expect(req.rows.filter(r=>r.decision==="cut").map(r=>r.state)).toEqual([28,28]);
    expect(stateInspection(a,{view:"progress_requirements",preference:"direct",rule:"pair",required:["two_pairs"],offset:5,limit:1})).toMatchObject({
      next:6,total:24,before:{tests:[["two_pairs",false,2]]},items:[["two_pairs",5,expect.any(Number),28,
        "right.fixture.release","cut",28,"block",false]]
    });
    const child=assemble(progressDraft(p,"two_pairs",contract));
    const trace=evaluate(child,{},false,false,"two_pairs").events!;
    expect(trace.violations).toEqual([]);
    expect(trace.attempts.filter(s=>s.event==="left.fixture.gauge"&&s.result==="fired")).toHaveLength(2);
  });

  it("does not release an over-budget system even if all requested commands succeed",()=>{
    const b=example("fleet");
    b.pools![0].limit=1;
    const source=assemble(b),{a,id}=trackCycle(source,eligible(explore(source)).map(r=>r.id)),g=explore(a);
    const {review:p,contract}=proposeProgress(a,g,id,"direct",source,["handover"]);
    expect(p.status).toBe("conflict");
    expect(contract).toMatchObject({ok:false,checks:[{missed:0,pool:{peak:2,limit:1},issue:"Insufficient capacity in accelerator"}]});
    if(p.status==="unknown") throw Error("Incomplete");
    expect(certificate(a,g,p,undefined,source,contract).candidate).toBeUndefined();
    expect(()=>progressDraft(p,undefined,contract)).toThrow(/capacity/);
  });

  it("uses the sensor, delayed commands and source blocking rules without changing the original simulation",()=>{
    const a=plant(),g=explore(a);
    const initial=evaluate(a,{},false,false,"run").events!;
    expect(initial.missed).toEqual([1]);
    const {review:p,requests:req,contract}=proposeProgress(a,g,"done","preserve",undefined,["run"]);
    expect(req?.rows.map(r=>[r.decision,r.time])).toEqual([["keep",0],["cut",.2],["external",.4]]);
    expect(contract?.ok).toBe(true);
    expect(evaluate(a,{},false,false,"run").events).toEqual(initial);
    const child=assemble(progressDraft(p,"run",contract));
    expect(collectRequests(child,explore(child),["run"]).rows.map(r=>r.decision)).toEqual(["keep","existing","external"]);
    const sensors=child.book;
    sensors.scenarios![0].commands[1].expect="fire";
    const blocked=assemble(sensors);
    expect(()=>collectRequests(blocked,explore(blocked),["run"])).toThrow(/already blocks/);
    sensors.scenarios![0].commands[2].expect="block";
    expect(()=>assemble(sensors)).toThrow(/External/);
  });

  it("refuses untriggered commands, unavailable events, excessive sets and partial or mixed searches",()=>{
    for(const [commands,msg] of [
      [[{event:"begin",when:{path:"level",op:"gte",threshold:200},expect:"fire"}],/never triggered/],
      [[{event:"finish",at:1}],/unavailable/],
      [[],/no event/]
    ] as [ScenarioInput["commands"], RegExp][]) {
      const a=plant(commands);
      expect(()=>collectRequests(a,explore(a),["run"])).toThrow(msg);
    }
    const a=plant(),g=explore(a);
    for(const ids of [[],["run","run"],["unknown"],Array.from({length:9},(_,i)=>"shift_"+i)])
      expect(()=>collectRequests(a,g,ids)).toThrow();
    expect(()=>collectRequests(plant(),g,["run"])).toThrow(/Complete/);
    expect(()=>collectRequests(a,explore(a,1),["run"])).toThrow(/Complete/);
    expect(()=>collectRequests({...a,work:2_000_001},g,["run"])).toThrow(/fewer/);
  });

  it("keeps required choices at a checkpoint and refuses an imposed deadlock or a stale edge reference",()=>{
    const a=plant([{event:"begin",at:0,expect:"block"}]),g=explore(a);
    const {review:p,requests:req}=proposeProgress(a,g,"done","preserve",undefined,["run"]);
    if(p.status!=="impossible" || !req) throw Error("Expected a nonterminal deadlock");
    expect(p.path).toMatchObject({stop:"deadlock",moves:[],start:0,end:0});
    const {rule,rank,removed}=p.game;
    expect(validPartition(g,rule,rank,removed,req.terms)).toBe(true);
    const e=g.nodes[0].out[0],external=g.edges.find(t=>g.network.actions[t.action].external)!;
    for(const terms of [
      {keep:new Set([e]),cut:new Set([e])},
      {keep:new Set<typeof e>(),cut:new Set([e,external])},
      {keep:new Set<typeof e>(),cut:new Set([{...e}])}
    ]) {
      expect(validPartition(g,rule,rank,removed,terms)).toBe(false);
      expect(()=>replayPartition(a,g,rule.id,"direct",rank,removed,terms)).toThrow(/Invalid/);
    }
  });

  it("holds a changed request transcript even when its aggregate passes",()=>{
    const a=plant(),g=explore(a);
    const {review,requests}=proposeProgress(a,g,"done","direct",undefined,["run"]);
    if(!requests) throw Error("Missing trace");
    const changed={...requests,rows:requests.rows.map(r=>({...r,time:r.time+1}))};
    const mismatch=checkRequests(a,review,changed);
    expect(mismatch.contract?.checks?.[0]).toMatchObject({ok:false,missed:0,issue:"The replay diverged from the requested commands."});
    expect(mismatch.review.status).toBe("conflict");
    expect(()=>checkRequests(a,review,collectRequests(a,explore(a),["run"]))).toThrow(/Reconstruct/);
  });
});
