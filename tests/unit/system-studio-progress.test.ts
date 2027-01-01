import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { blank, example } from "@/domain/studio/examples";
import { editDefinition, type Edit } from "@/domain/studio/editing";
import { evaluate } from "@/domain/studio/evaluate";
import { explore, propose } from "@/domain/studio/states";
import { progress, progressTrace, replayPartition, retains, solveProgress, validPartition, verifiesProjection } from "@/domain/studio/progress";
import { certificate, progressBounds, progressDraft, progressExercise } from "@/domain/studio/progress-review";
import { tla } from "@/domain/studio/state-export";
import { stateInspection } from "@/domain/studio/state-agent";

type Machine=NonNullable<Extract<Edit,{op:"protocol"}>["value"]>;
function system(overrides:Partial<Machine>={}) {
  const a=assemble(blank("Checkpoint"));
  const value:Machine={
    states:[{id:"a",name:"A"},{id:"b",name:"B"},{id:"end",name:"End",terminal:true}],
    initial:"a",
    transitions:[{from:"a",on:"begin",to:"b"},{from:"b",on:"finish",to:"end"}],
    rules:[{id:"goal",name:"Handoff",kind:"recur",when:[{state:"end"}]}],
    ...overrides
  };
  return assemble(editDefinition(a,"",[{op:"protocol",value}]));
}
function line() {
  const a=assemble(example("line")),g=explore(a);
  const review=progress(a,g,"pair");
  if(review.status!=="ready" || !review.book) throw new Error("Expected a verified policy.");
  return {a,g,review,book:review.book};
}

describe("recurring checkpoints",()=>{
  it("distinguishes possible, eventual and recurring visits after a one-way handoff",()=>{
    const a=system({rules:(["reach","eventually","recover","recur"] as const)
      .map((kind,i)=>({id:"r"+i,kind,name:kind,when:[{state:"b"}]}))});
    const g=explore(a);
    expect(g.findings.map(f=>f.verdict)).toEqual(["pass","pass","fail","fail"]);
    expect(g.findings[3].witness).toBe(2);
    const p=progress(a,g,"r0");
    expect(p).toMatchObject({status:"impossible",path:{end:2,stop:"terminal"}});
    if(p.status!=="impossible") throw new Error();
    expect([...p.game.removed]).toEqual([2,2,1]);
    expect(p.game.winning).toBe(0);
    const spec=tla(g.network);
    expect(spec.temporal).toContain("PROPERTY Progress3");
    expect(spec.module).toContain("Progress3 == []<>(");
  });

  it("accepts a final checkpoint, distinguishes an unexpected stop and cannot assume fairness",()=>{
    const a=system(),g=explore(a);
    const p=progress(a,g,"goal");
    expect(p.status).toBe("satisfied");
    if(p.status!=="satisfied") throw new Error();
    expect(progressBounds(p)).toMatchObject({first:2,returnWithin:undefined});
    expect(progressTrace(g,p.game,2)).toMatchObject({stop:"terminal",moves:[]});
    expect(()=>progressDraft(p)).toThrow(/No new/);
    const stopped=system({states:[{id:"a",name:"Stopped"}],transitions:[],rules:[{id:"goal",name:"Here",kind:"recur",when:[{state:"a"}]}]});
    expect(explore(stopped).findings[0].verdict).toBe("pass");
    expect(progress(stopped,explore(stopped),"goal")).toMatchObject({status:"impossible",path:{stop:"deadlock"}});
    const trapped=system({transitions:[{from:"a",on:"defer",external:true,to:"a"},{from:"a",on:"finish",to:"end"}]});
    const q=progress(trapped,explore(trapped),"goal");
    expect(q).toMatchObject({status:"impossible",path:{repeats:0,stop:"cycle"}});
    expect(()=>progressDraft(q)).toThrow(/No controller/);
  });

  it("reduces the press line to a repeatable policy and retains every compulsory branch",()=>{
    const {a,g,review:p,book}=line();
    expect([g.nodes.length,g.edges.length]).toEqual([169,703]);
    expect(propose(a,g).next?.findings.find(f=>f.rule.id==="pair")).toMatchObject({verdict:"fail"});
    expect(progressBounds(p)).toEqual({first:11,returnWithin:13,fromAny:12,checkpoints:1,reachable:49,events:99,external:28,cuts:70,guards:4});
    expect(p.next.ok).toBe(true);
    expect(p.next.findings.map(f=>f.verdict)).toEqual(["pass","pass","pass","pass"]);
    expect(g.network.actions.find(act=>act.id==="transfer")?.moves).toHaveLength(4);
    expect(book.definitions[0].protocol?.rules).toHaveLength(2);
    expect(a.root.definition.protocol?.blocks).toHaveLength(0);
    for(const b of p.blocks) {
      expect(b.when).toHaveLength(1);
      expect(b.event.startsWith(b.when[0].path+".")).toBe(true);
    }
    expect(p.game.detours).toMatchObject({complete:true,added:14});
    for(const i of p.projection.reachable) {
      const path=progressTrace(g,p.game,i);
      expect(path.stop).toBe("checkpoint");
      expect(path.moves.length).toBe(p.game.rank[i]||13);
      for(const e of g.nodes[i].out) if(g.network.actions[e.action].external) expect(retains(p.game,e)).toBe(true);
    }
    const saved=assemble(book);
    expect(progress(saved,explore(saved),"pair")).toMatchObject({status:"satisfied"});
  });

  it("treats scenario expectations as an explicit guard on a state-certified candidate",()=>{
    const {a,g,review:p,book}=line();
    const alt=progress(a,g,"pair","direct");
    if(alt.status!=="ready" || !alt.book) throw new Error();
    expect(progressBounds(alt)).toMatchObject({first:9,returnWithin:11,reachable:36,guards:6});
    const heavier=evaluate(assemble(book),{"left.ram.rating":2200},false,false,"two_pairs");
    expect(heavier.events?.ok).toBe(true);
    const overload=structuredClone(book);
    overload.pools![0].limit=3569;
    expect(progressExercise(overload,"two_pairs")).toMatchObject({ok:false,missed:0,issue:"Insufficient capacity in panel"});
    const tighter=structuredClone(book);
    tighter.definitions[0].measures[0].max=3500;
    expect(progressExercise(tighter,"two_pairs")).toMatchObject({ok:false,issue:"Outside limits at demand"});
    expect(heavier.demands[0]).toMatchObject({peak:4170,margin:-170,fits:false});
    expect(progressExercise(a.book,"two_pairs")).toMatchObject({ok:false,missed:14,violations:1});
    expect(progressExercise(book,"two_pairs")).toMatchObject({ok:true,active:24,fired:22,blocked:2});
    expect(progressExercise(alt.book,"two_pairs")).toMatchObject({ok:false,missed:2,firstMiss:"left.fixture.gauge"});
    expect(progressDraft(p,"two_pairs")).toEqual(book);
    expect(()=>progressDraft(alt,"two_pairs")).toThrow(/missed/);
    expect(()=>progressDraft(p,"missing")).toThrow(/scenario/);
    const proof=certificate(a,g,alt,"two_pairs");
    expect(proof.candidate).toBeUndefined();
    expect(proof.trial?.after?.ok).toBe(false);
    for(const refine of [false,true]) {
      const result=evaluate(assemble(book),{},refine,false,"two_pairs");
      expect(result.events?.ok).toBe(true);
      expect(result.demands[0]).toMatchObject({limit:4000,peak:3570,fits:true,margin:430,declared:7});
      expect(result.readings[0].value).toBeCloseTo(3570);
      expect(result.readings[1].value).toBeCloseTo(7536);
    }
  });

  it("retains optional acyclic choices, including a pre-existing semantic detour",()=>{
    const a=system({transitions:[{from:"a",on:"begin",to:"b"},{from:"a",on:"skip",to:"end"},{from:"b",on:"finish",to:"end"}]});
    const g=explore(a);
    expect(progress(a,g,"goal")).toMatchObject({status:"satisfied",blocks:[]});
    expect(progress(a,g,"goal","direct")).toMatchObject({status:"ready",blocks:[{event:"begin"}]});
    const b=assemble(example("standby")),h=explore(b);
    expect(progress(b,h,"isolate","direct").status).toBe("conflict");
    expect(progress(b,h,"isolate").status).toBe("ready");
  });

  it("withholds proposals when another requirement breaks, the model differs or a search is partial",()=>{
    const {a,g}=line();
    const q=progress(a,g,"formed");
    expect(q.status).toBe("conflict");
    if(q.status!=="conflict") throw new Error();
    expect(q.next.findings.find(f=>f.rule.id==="pair")?.verdict).toBe("fail");
    expect(q.book).toBeUndefined();
    expect(()=>progressDraft(q)).toThrow(/unresolved/);
    expect(()=>progress(a,g,"left.hold")).toThrow(/positive/);
    expect(()=>progress(assemble(a.book),g,"pair")).toThrow(/current/);
    expect(()=>progress(a,g,"gone")).toThrow(/positive/);
    expect(progress(a,explore(a,4),"pair").status).toBe("unknown");
    expect(solveProgress(g,"pair",1)).toMatchObject({status:"unknown",work:0});
    expect(()=>stateInspection(a,{view:"progress_states",rule:"pair",state:2})).toThrow(/state/);
    expect(()=>stateInspection(a,{view:"progress_events",rule:"pair",state:300})).toThrow(/outside/);
  });

  it("replays the partition locally and detects corruption of the positive and negative claims",()=>{
    const {a,g,review:p}=line();
    const {rule,rank,removed}=p.game;
    expect(validPartition(g,rule,rank,removed)).toBe(true);
    const replay=replayPartition(a,g,rule.id,"preserve",rank,removed);
    expect(replay.status).toBe("ready");
    expect(replay).toMatchObject({book:p.book});
    const falseRank=rank.slice(); falseRank[0]=0;
    expect(validPartition(g,rule,falseRank,removed)).toBe(false);
    const falseLoss=removed.slice(); falseLoss[0]=1;
    expect(()=>replayPartition(a,g,"pair","preserve",rank,falseLoss)).toThrow(/Invalid/);
    const first=p.next.nodes[0].out[0];
    const before=first.to;
    first.to=first.from;
    expect(verifiesProjection(g,p.game,p.next)).toBe(false);
    first.to=before;
    p.next.network.actions[first.action].external=true;
    expect(verifiesProjection(g,p.game,p.next)).toBe(false);
    const b=assemble(example("research")),h=explore(b);
    const r=progress(b,h,"guaranteed");
    if(r.status!=="impossible") throw new Error();
    const fake=r.game.removed.slice();
    fake[0]=0;
    expect(validPartition(h,r.game.rule,r.game.rank,fake)).toBe(false);
    expect(r.path).toMatchObject({stop:"cycle",repeats:2,end:3});
    expect(h.network.actions[r.path.moves.at(-1)!.action].id).toBe("data.revise");
  });
});
