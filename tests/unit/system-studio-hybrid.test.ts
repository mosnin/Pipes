import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {analyze,evaluate} from "@/domain/studio/evaluate";
import {evidence} from "@/domain/studio/evidence";
import {example} from "@/domain/studio/examples";
import {book,component,constant,stock,flow,carry,outside,measure} from "@/domain/studio/examples/helpers";
import {protocolSchema,scenarioSchema,type ScenarioInput} from "@/domain/studio/format";
import {setScenario} from "@/domain/studio/scenario";
import {propose,explore} from "@/domain/studio/states";
import {materialize,study,type StudyInput} from "@/domain/studio/study";

function counter(commands:ScenarioInput["commands"], forbid=false, stop=6) {
  const d=component("test","Counter","Two speeds",
    [constant("rate","Rate",2,"item/s"),constant("limit","Bound",4,"item"),stock("count","Count",0,"item"),
      flow("produce","Produce","rate","item/s"),outside()],carry("outside","produce","count"),[],
    [measure("Output","count","end",{min:0})]);
  d.protocol=protocolSchema.parse({
    states:[{id:"off",name:"Off"},{id:"on",name:"On"}],initial:"off",
    transitions:[{from:"off",to:"on",on:"open"},{from:"on",to:"off",on:"close"}],
    rules:forbid ? [{id:"no",name:"Never open",kind:"forbid",when:[{state:"on"}]}] : []
  });
  const b=book(stop,1,"s",d);
  b.scenarios=[scenarioSchema.parse({id:"test",name:"Test",commands,
    couplings:[{machine:"",state:"off",parameter:"rate",value:0}]})];
  return b;
}
const controlled:StudyInput={"exercise":"cutout","axes":[{"path":"motor.limiter.ceiling","values":[42,44,46,48,50]}],"objective":{"reading":10,"direction":"min"},"validation":[{"shaft.load":2.9},{"motor.armature.r":0.6},{"shaft.load":3.1,"motor.armature.r":0.665}]};

describe("Numerical and discrete dynamics on one clock",()=>{
  it.each(["euler","rk4"] as const)("keeps a mode steady through each %s stage and restores the override",method=>{
    const b=counter([{event:"open",at:1.2},{event:"close",at:4},{event:"open",at:6}]);
    b.method=method;
    const a=assemble(b);
    const result=evaluate(a,{rate:3},false,true,"test");
    expect(result.events?.ok).toBe(true);
    expect(result.events?.attempts.map(x=>x.time)).toEqual([2,4,6]);
    expect(result.events?.final).toEqual({"":"on"});
    expect(Array.from(result.run.series.rate)).toEqual([0,0,3,3,0,0,3]);
    expect(Array.from(result.run.series.count)).toEqual([0,0,0,3,6,6,6]);
    expect(result.readings[0].value).toBe(6);
    expect(evaluate(a,{rate:3},true,false,"test").readings[0].value).toBe(7.5);
    expect(evaluate(a).readings[0].value).toBe(12);
    expect(evaluate(a).events).toBeUndefined();
  });

  it("reads a common snapshot and re-arms only after the signal clears",()=>{
    const a=assemble(counter([
      {event:"open",at:0},
      {event:"close",when:{path:"rate",op:"gte",threshold:2},repeat:true,expect:"fire"},
      {event:"open",after:{event:"close",delay:.5}},
      {event:"open",at:3,expect:"observe"}
    ]));
    const {events,run}=evaluate(a,{},false,false,"test");
    expect(events?.attempts.map(x=>[x.step,x.event,x.result])).toEqual([
      [0,"open","fired"],[1,"close","fired"],[2,"open","fired"],[3,"close","fired"],[3,"open","fired"]
    ]);
    expect(events?.ok).toBe(true);
    expect(run.series.count.at(-1)).toBe(10);
  });

  it("distinguishes unsatisfied guards, missing signals, simultaneous transitions and forbidden intermediate states",()=>{
    const a=assemble(counter([
      {event:"close",at:0,expect:"block"},{event:"open",at:0},
      {event:"close",after:{event:"open",delay:0}},
      {event:"open",when:{path:"count",op:"gte",threshold:"limit"},expect:"fire",from:1,until:4}
    ],true));
    const {events}=evaluate(a,{},false,false,"test");
    expect(events).toMatchObject({active:4,missed:[0,3],final:{"":"off"},ok:false,
      violations:[{time:0,step:0,attempt:1,rule:"no"}]});
    expect(events?.attempts.map(x=>x.result)).toEqual(["unavailable","fired","fired"]);
    const b=counter([{event:"open",at:0}],true);
    b.definitions[0].protocol!.initial="on";
    expect(evaluate(assemble(b),{},false,false,"test").events?.violations[0].attempt).toBe(-1);
  });

  it("uses compatible units and rejects bad triggers, shared writers and reservation changes",()=>{
    const b=counter([]),a=assemble(b);
    const check=(overrides:Partial<ScenarioInput>)=>()=>assemble(setScenario(a,{...b.scenarios![0],...overrides}));
    expect(check({commands:[{event:"close",when:{path:"count",op:"gte",threshold:"rate"}}]})).toThrow(/units differ/);
    expect(check({commands:[{event:"open",at:6.1}]})).toThrow(/outside/);
    expect(check({commands:[{event:"open",after:{event:"open",delay:0}}]})).toThrow(/earlier/);
    expect(check({commands:[{event:"close",when:{path:"count",op:"lte",threshold:2},from:3,until:1}]})).toThrow(/window/);
    expect(check({couplings:[...b.scenarios![0].couplings,...b.scenarios![0].couplings]})).toThrow(/Duplicate/);
    expect(()=>assemble({...b,scenarios:[b.scenarios![0],b.scenarios![0]]})).toThrow(/Duplicate/);
    expect(()=>setScenario(a,null)).toThrow(/Invalid/);
    expect(()=>evaluate(a,{},false,false,"missing")).toThrow(/Unknown scenario/);
    const drive=assemble(example("drive"));
    const bad=(extra:Partial<ScenarioInput>)=>()=>assemble(setScenario(drive,{...drive.book.scenarios![0],...extra}));
    expect(bad({commands:[{event:"trip",at:0,expect:"block"}]})).toThrow(/External/);
    expect(bad({couplings:[...drive.book.scenarios![0].couplings,{machine:"control",state:"idle",parameter:"power.bus",value:4}]})).toThrow(/one machine/);
    const research=assemble(example("research"));
    expect(()=>assemble(setScenario(research,{name:"Test",id:"test",couplings:[{machine:"data",state:"done",parameter:"data.capacity",value:0}]}))).toThrow(/reservation/);
  });

  it("exposes an unsafe restart and preserves a current failure after interlocking",()=>{
    const a=assemble(example("drive"));
    const bad=evaluate(a,{},false,false,"thermal");
    expect(bad.events?.missed).toEqual([4,5,6]);
    expect(bad.events?.violations).toHaveLength(1);
    expect(bad.events?.attempts[4]).toMatchObject({time:2.25,result:"fired"});
    const next=assemble(propose(a,explore(a)).book);
    const good=evaluate(next,{},false,false,"thermal");
    expect(good.events).toMatchObject({ok:true,active:7,fired:6,blocked:1});
    expect(good.readings[10].value).toBeGreaterThan(88);
    expect(good.readings[10].pass).toBe(false);
  });

  it("charges a bounded number of events even with alternating reactive modes",()=>{
    const a=assemble(counter([
      {event:"open",when:{path:"rate",op:"lte",threshold:0},repeat:true},
      {event:"close",when:{path:"rate",op:"gte",threshold:1},repeat:true}
    ],false,2100));
    expect(()=>evaluate(a,{},false,false,"test")).toThrow(/2048 event/);
  });

  it("captures recurrent switching and exposes failures under changed demand",()=>{
    const a=assemble(example("water"));
    const first=evaluate(a,{},false,false,"reserve");
    expect(first.events?.attempts.map(x=>Number(x.time.toFixed(2)))).toEqual([12.45,23.65,37.2]);
    expect(first.events).toMatchObject({ok:true,fired:3,final:{dispatch:"eco"}});
    expect([first.passed,first.tested]).toEqual([5,5]);
    const s=study(a,{"exercise":"reserve","axes":[{"path":"dispatch.gain","values":[18,22,26,30,36]}],"validation":[{"district.event":170},{"district.event":180}],"objective":{"reading":5,"direction":"max"}});
    expect(s.confirmed).toBe(false);
    expect(s.trials.some(t=>!t.complete && t.phase==="validation")).toBe(true);
  });

  it("checks temporal safety beyond the replay, timing tolerances, event order and incomplete comparisons",()=>{
    const s:StudyInput={exercise:"test",axes:[{path:"rate",values:[3]}],
      validation:[{limit:5}],objective:{reading:0,direction:"max"},maxDrift:1};
    const cmd=[{event:"open",at:.1}];
    const a=assemble(counter(cmd));
    expect(study(a,s)).toMatchObject({confirmed:true,verification:{sameSequence:true,maxShift:.5}});
    expect(study(a,{...s,maxEventShift:.2})).toMatchObject({safe:true,confirmed:false});
    expect(study(a,{...s,finer:false})).toMatchObject({safe:true,confirmed:false});
    const b=assemble(counter([...cmd,{event:"close",at:.7,expect:"observe"}]));
    expect(study(b,s).verification?.sameSequence).toBe(true);
    const c=assemble(counter([...cmd,{event:"close",when:{path:"count",op:"gte",threshold:.5},until:1.2,expect:"observe"}]));
    expect(study(c,s)).toMatchObject({confirmed:false,verification:{sameSequence:false}});
    const idle=assemble(counter([{event:"close",at:0,expect:"observe"}],true));
    expect(study(idle,s)).toMatchObject({safe:false,confirmed:false,verification:{ok:false}});
    expect(()=>study(a,{maxEventShift:1})).toThrow(/scenario/);
  });

  it("screens a current limiter, repeats the selected variant and exports unlabelled event evidence",async()=>{
    const a=assemble(example("regulated"));
    const s=study(a,controlled);
    expect(s).toMatchObject({selected:1,confirmed:true,safe:true,verification:{ok:true,rules:4,passed:4,sameSequence:true,maxShift:0}});
    expect(s.trials).toHaveLength(15);
    expect(s.largestDrift).toBeLessThan(.004);
    const winner=assemble(materialize(a,s.candidates[s.selected]));
    expect(winner.controls.get("motor.limiter.ceiling")).toBe(42);
    const extreme=evaluate(a,{"motor.armature.r":.53},false,false,"cutout");
    expect(extreme.readings[10].value).toBeGreaterThan(57);
    expect(evaluate(a,{},false,false,"reactive").passed).toBeLessThan(4);
    const result=analyze(a,{},"cutout");
    const packet=await evidence(a,result,s);
    expect(packet.format).toBe("fabric1.evidence.v2");
    expect(packet.protocol?.expected).toEqual([1,1,1,1,0,1,1]);
    expect(packet.cases[0].events?.steps[4]).toEqual([4,0,2.25]);
    expect(JSON.stringify(packet)).not.toMatch(/power\.charge|cooling|cutout|Forced trip|\.regulator\.|\.ceiling|motor|control\./i);
    expect((await evidence(a,analyze(a))).format).toBe("fabric1.evidence.v1");
  },60000);
});

describe("Fixed controller clocks and repeated transfer",()=>{
  it("uses whole control intervals, holds state between checks and ignores the order of unrelated firings",()=>{
    const b=counter([{event:"open",at:.1},{event:"close",after:{event:"open",delay:.1,each:true}},{event:"open",at:6}]);
    b.scenarios![0].period=2;
    const a=assemble(b);
    for (const fine of [false,true]) {
      const r=evaluate(a,{},fine,false,"test");
      expect(r.events?.attempts.map(x=>x.time)).toEqual([2,4,6]);
      expect(r.readings[0].value).toBe(4);
    }
    for (const period of [0,.1,1.5,4,99]) {
      b.scenarios![0].period=period;
      expect(()=>assemble(b)).toThrow(/period|scenario/);
    }
  });

  it("follows earlier firings once per controller tick without self-scheduling",()=>{
    const b=counter([{event:"open",at:0},{event:"close",at:0},{event:"open",at:0},
      {event:"open",at:2},{event:"close",after:{event:"open",delay:1,each:true}},
      {event:"open",after:{event:"open",delay:1,each:true},expect:"observe"}]);
    const r=evaluate(assemble(b),{},false,false,"test");
    expect(r.events?.attempts.filter(x=>x.command===4).map(x=>x.time)).toEqual([1]);
    expect(r.events?.attempts.filter(x=>x.command===5).map(x=>x.time)).toEqual([1]);
    expect(r.events?.missed).toEqual([3]);
    const c=counter([{event:"open",at:0},{event:"open",at:2},{event:"open",at:4},
      {event:"close",after:{event:"open",delay:1,each:true}}]);
    expect(evaluate(assemble(c),{},false,false,"test").events?.attempts.map(x=>x.step)).toEqual([0,1,2,3,4,5]);
  });

  it("integrates sample-aligned steps and pulses without introducing a sixth of a step before the jump",()=>{
    const b=counter([]);
    const p=b.definitions[0].parts.find(x=>x.id==="produce")!;
    if (p.kind!=="flow") throw new Error("Missing rate");
    p.equation="step(rate, 2) + rate * pulse(3, 2)";
    const ordinary=evaluate(assemble(b));
    expect(ordinary.run.series.count[2]).toBeCloseTo(1/3,10);
    b.sampledForcing=true;
    const a=assemble(b);
    expect(Array.from(evaluate(a).run.series.count)).toEqual([0,0,0,2,6,10,12]);
    expect(evaluate(a,{},true).readings[0].value).toBe(12);
  });

  it("distinguishes standby support, a repeated fault and a simultaneous loss of both drives",async()=>{
    const a=assemble(example("standby"));
    const g=explore(a);
    expect([g.complete,g.ok,g.nodes.length,g.findings.length]).toEqual([true,true,13,6]);
    const single=evaluate(a,{},false,false,"reactive");
    const disabled=evaluate(a,{available:0},false,false,"reactive");
    expect(single.passed).toBe(6);
    expect(single.readings.find(x=>x.name==="Tracking error")?.value).toBeCloseTo(.5623,3);
    expect(disabled.readings.find(x=>x.name==="Tracking error")?.value).toBeGreaterThan(2);
    const multi=evaluate(a,{},false,false,"recurring");
    expect(multi.events).toMatchObject({ok:true,blocked:3,missed:[],violations:[]});
    expect(multi.events?.attempts.filter(x=>x.event==="trip")).toHaveLength(3);
    for (let i=0;i<multi.run.times.length;i++) {
      if(multi.run.series.normal[i]+multi.run.series.backup[i]>1) throw new Error("Dual engagement");
    }
    const packet=await evidence(a,multi);
    expect(packet.protocol?.period).toBe(.025);
    expect(packet.sampledForcing).toBe(true);
    const loss=evaluate(a,{"reserve.cooling.pack.coil.capacity":10},false,false,"recurring");
    expect(loss.events?.attempts.some(x=>x.event==="disconnect" && x.result==="fired")).toBe(true);
    expect(loss.events?.violations).toEqual([]);
  },60000);
});
