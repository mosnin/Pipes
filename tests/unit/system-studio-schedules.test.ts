import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { evaluate } from "@/domain/studio/evaluate";
import { evidence } from "@/domain/studio/evidence";
import { example } from "@/domain/studio/examples";
import { catalog, recheck, summarizeStudy } from "@/domain/studio/ledger";
import { snapshot } from "@/domain/studio/release";
import { diagnose } from "@/domain/studio/resolution";
import { scenario, setScenario } from "@/domain/studio/scenario";
import { materialize, study, studySchema, type Study } from "@/domain/studio/study";
import { replayTimedCase } from "@/domain/studio/temporal/case";
import { generateSchedules, scheduleKey, type ScheduleSpec } from "@/domain/studio/schedules/family";
import { burstOrders, pressOrders, repeating, startingOrders } from "@/domain/studio/schedules/seed";
import { describeOrder, keepOrder, orderAt, replayOrder } from "@/domain/studio/schedules/case";
import { orderResults, schedulePlan } from "@/domain/studio/schedules/run";

const source=assemble(example("bursts"));
const line=assemble(example("shifts"));
const burst=burstOrders(),press=pressOrders();
const key=(s:ScheduleSpec)=>generateSchedules(source,s).orders.map(x=>scheduleKey(source,x.exercise));
const run=()=>study(source,{schedules:burst});
let original:Study,thermal:Study;
const tests=()=>original??=run();
const shifts=()=>thermal??=study(line,startingOrders(line));

describe("schedule families",()=>{
  it("enumerates stream-local batches and partitions a family without gaps",()=>{
    const {orders}=generateSchedules(source,burst);
    const keys=key(burst);
    expect(new Set(keys).size).toBe(64);
    expect(orders[1].lanes).toEqual([1,0,0,0,0,0]);
    expect(orders[1].exercise.commands[6]).toMatchObject({at:2.1,event:"west.grant_vision",expect:"fire"});
    expect(orders[2].exercise.commands[6]).toMatchObject({at:2.1,event:"west.grant_vision"});
    expect(orders[3].exercise.commands[6]).toMatchObject({at:2.1,event:"west.grant_language"});
    for(const size of [0,1,2,3,6]){
      for(let n=0;n<2**size;n++){
        const prefix=orders[n].lanes.slice(0,size);
        expect(key({...burst,prefix})).toEqual(keys.filter((_,k)=>k%2**size===n));
      }
    }
  });

  it("supports mixed widths, three and four streams with no forced round robin",()=>{
    const base=scenario(source,"mirror");
    const commands=base.commands;
    const book=setScenario(source,{...base,id:"extra",commands:commands.slice(1,7)});
    const other=assemble(setScenario(assemble(book),{...base,id:"fourth",commands:commands.slice(2,8)}));
    const lanes=[...burst.lanes,{source:"extra",batch:1},{source:"fourth",batch:1}];
    for(const n of [3,4]) {
      const {orders}=generateSchedules(other,{lanes:lanes.slice(0,n),slots:3,prefix:[],cadence:2});
      expect(orders.length).toBe(n**3);
      expect(orders.at(-1)?.exercise.commands).toHaveLength(3);
      expect(orders[n*n-1].lanes).toEqual([n-1,n-1,0]);
      expect(orders[n*n-1].exercise.commands).toHaveLength(5);
    }
  });

  it("refuses duplicate workloads, incorrect clocks and exhausted sources",()=>{
    const check=(update:Partial<ScheduleSpec>,a=source)=>()=>generateSchedules(a,{...burst,...update});
    const base=scenario(source,"mirror");
    const copy=(update:object)=>assemble(setScenario(source,{...base,id:"mirror",...update},"mirror"));
    expect(check({slots:7})).toThrow(/128 orders/);
    expect(check({prefix:[2]})).toThrow(/valid stream/);
    expect(check({cadence:.8})).toThrow(/spacing/);
    expect(check({cadence:1.11})).toThrow(/align/i);
    expect(check({cadence:4})).toThrow(/extend/i);
    expect(check({slots:10,prefix:Array(10).fill(0)})).toThrow(/needs 10 batches/);
    expect(check({ambient:"mirror"})).toThrow(/separate background/);
    expect(check({lanes:[burst.lanes[0],burst.lanes[0]]})).toThrow(/once/);
    expect(check({},copy({period:undefined}))).toThrow(/sampling period/);
    expect(check({},copy({commands:base.commands.slice(1)}))).toThrow(/whole batches/);
    expect(check({},copy({commands:[...base.commands].reverse()}))).toThrow(/by time/);
    expect(check({},copy({commands:base.commands.map(c=>({...c,expect:"observe"}))}))).toThrow(/fire or block/);
    expect(check({},copy({commands:scenario(source,"twelve").commands}))).toThrow(/same commands/);
    expect(()=>generateSchedules(line,{...press,ambient:undefined,lanes:[press.lanes[0],{source:"feeders",batch:1}]}))
      .toThrow(/timed commands/);
  });

  it("does not hide repeated inputs behind reordered times or new expectations",()=>{
    const base=scenario(source,"mirror");
    const id=scheduleKey(source,base);
    const commands=base.commands.map(c=>({...c,expect:"block" as const})).reverse();
    expect(scheduleKey(source,{...base,id:"alias",name:"Fresh",commands})).toBe(id);
    expect(scheduleKey(source,{...base,period:.2})).not.toBe(id);
    const together=scenario(line,"together"),swapped=[...together.commands];
    [swapped[0],swapped[1]]=[swapped[1],swapped[0]];
    expect(scheduleKey(line,{...together,commands:swapped})).not.toBe(scheduleKey(line,together));
  });

  it("prices each required walk, command and clock and rejects incompatible controls",()=>{
    const plan=(s:ScheduleSpec,over:object={})=>()=>schedulePlan(source,studySchema.parse({schedules:s,...over})).plan;
    expect(plan(burst)()).toMatchObject({runs:128,preparation:24,commands:18,work:source.work*(128+24)});
    expect(plan(burst,{finer:true})).toThrow(/256 trials/);
    expect(plan(burst,{exercise:"solo"})).toThrow(/own experiment/);
    expect(plan(burst,{maxEventShift:.2})).toThrow(/finer clock/);
    expect(plan(burst,{paired:false})).toThrow(/own experiment/);
    expect(plan({...burst,candidate:undefined})).toThrow(/candidate/);
    expect(plan({...burst,reference:{rule:"hire",preference:"direct"}})).toThrow(/same goal/);
    expect(plan({...burst,required:["fake"]})).toThrow(/Unknown scenario/);
    expect(plan({...burst,required:["west","west"]})).toThrow();
  });
});

describe("design vs validation",()=>{
  it("freezes a local and a shared counter and reports the cost of a gain",()=>{
    const data=tests();
    expect(data).toMatchObject({safe:true,improved:true,confirmed:false,selected:1});
    expect(data.schedules).toMatchObject({orders:64,overlap:[],regressions:[],uncertain:[],designs:[
      {states:850,guards:22,verified:true,returnWithin:19,longestGap:24,passes:19,misses:255},
      {states:619,guards:6,verified:true,returnWithin:37,longestGap:45,passes:64,misses:0}
    ]});
    expect(data.schedules?.gains).toHaveLength(45);
    expect(data.spec.validation).toHaveLength(64);
    expect(data.request?.validation).toHaveLength(0);
    const book=materialize(source,data.candidates[0]);
    expect(book.scenarios).toEqual(source.book.scenarios);
    expect(book.definitions).not.toEqual(source.book.definitions);
  },15000);

  it("reconstructs the first guard using the actual reference, and rejects a mismatched receipt",()=>{
    const data=tests();
    const order=orderAt(source,data,1);
    const result=describeOrder(data,order);
    expect(result).toMatchObject({change:"gain",lanes:[1,0,0,0,0,0]});
    expect(result.designs[0]).toMatchObject({command:6,misses:12,first:2.1,issue:"west.grant_vision blocked"});
    const replay=replayOrder(source,data,1,0);
    expect(replay.reason).toMatchObject({step:6,reason:"guard",terms:expect.arrayContaining([
      expect.objectContaining({path:"service_cycle",value:"wait_3"})])});
    expect(replayOrder(source,data,1,1).reason).toBeUndefined();
    expect(()=>replayOrder(source,data,1,1,true)).toThrow(/recorded clock/);
    const changed=structuredClone(data);
    changed.trials[1].events!.steps[6][1]=1;
    expect(()=>replayOrder(source,changed,1,0)).toThrow(/did not reproduce/);
  },15000);

  it("keeps a preselected losing policy selected and records losses",()=>{
    const data=study(source,{schedules:{...burst,candidate:burst.reference,reference:burst.candidate}});
    expect(data).toMatchObject({selected:1,safe:false,improved:false,confirmed:false});
    expect(data.schedules?.regressions).toEqual(tests().schedules?.gains);
  },15000);

  it("pairs both policies with the same prefix and checks the recorded condition",()=>{
    const data=study(source,{schedules:{...burst,prefix:[1]},finer:true});
    expect(data).toMatchObject({confirmed:true,safe:true,improved:true,schedules:{orders:32,uncertain:[],regressions:[]}});
    expect(data.schedules?.gains).toHaveLength(26);
    const first=orderResults(data,0,0);
    expect(first).toMatchObject({ok:false,unstable:false,fine:{scenario:6,pair:{reasons:["criteria"]}}});
    expect(replayOrder(source,data,0,0,true).trace[6]).toMatchObject({event:"west.grant_vision",miss:true});
    expect(diagnose(source,data,1)).toMatchObject({candidate:0,condition:0,phase:"validation",eventMisses:12,fixedSampling:true});
  },15000);

  it("adds a counterexample on a new source and preserves exposure across versions",async()=>{
    const data=tests();
    const parent=await snapshot(source);
    const before=await summarizeStudy("lab",parent.id,source,data);
    expect(()=>keepOrder(source,data,1,"solo")).toThrow(/unused/);
    expect(()=>keepOrder(source,data,128,"invalid")).toThrow(/index/);
    const copy=assemble(keepOrder(source,data,1,"witness"));
    expect(copy.book.definitions).toEqual(source.book.definitions);
    expect(source.book.scenarios?.some(t=>t.id==="witness")).toBe(false);
    const next=await snapshot(copy,parent.id);
    const more=study(copy,repeating(data,"witness")!);
    expect(more).toMatchObject({confirmed:false,schedules:{overlap:[1],designs:[{passes:40,longestGap:36},{passes:64}]}});
    const after=await summarizeStudy("lab",next.id,copy,more);
    const table=catalog([next,parent],[after.log,before.log]);
    expect(table.experiments.find(t=>t.release===next.id)?.coverage).toMatchObject({reused:64,seenInDesign:1});
    expect((await recheck("lab",next,JSON.parse(JSON.stringify(after.record)))).status).toBe("matched");
  },30000);

  it("flags tampering independently at each evidence layer",async()=>{
    const parent=await snapshot(source);
    const {record}=await summarizeStudy("lab",parent.id,source,structuredClone(tests()));
    record.study.spec.validation.pop();
    record.study.trials[1].events!.steps[6][1]=1;
    record.study.schedules!.gains=[];
    record.schedules!.passes=0;
    record.confirmed=true;
    const result=await recheck("lab",parent,record);
    expect(result).toMatchObject({status:"different",first:1,differences:1});
    expect(result.issues).toEqual(expect.arrayContaining(["expanded schedules","schedule summary","cases","schedules","summary"]));
  },15000);
});

describe("continuous exposure in a scheduled line",()=>{
  it("finds overload with no missed command, preserves delayed feeds and reproduces timing",()=>{
    const data=shifts();
    expect(data).toMatchObject({safe:false,confirmed:false,verification:{ok:true},
      schedules:{orders:16,uncertain:[],designs:[{verified:false,passes:8,misses:0},{verified:true,passes:8,misses:0}]}});
    const {trace,result,reason}=replayOrder(line,data,0,1);
    expect(reason).toBeUndefined();
    expect(trace).toHaveLength(42);
    expect(trace.filter(t=>t.event==="left.fixture.feed").map(t=>t.time.toFixed(1))).toEqual(["2.1","4.1","6.1"]);
    expect(result.readings[2]).toMatchObject({variable:"heat",pass:false});
    expect(result.readings[2].value).toBeCloseTo(882.13325996,6);
    expect(data.trials[0].timing![0].slice(0,2)).toEqual(["fail",276]);
    expect(replayTimedCase(line,data,33)).toMatchObject({candidate:1,phase:"validation",condition:0,fine:true});
    expect(diagnose(line,data,33)).toMatchObject({fixedSampling:true,totalBreaches:1,eventMisses:0,timing:{verdicts:["fail"]}});
    expect(diagnose(line,data,43)).toMatchObject({fixedSampling:true,totalBreaches:0,timing:{verdicts:["pass"]}});
    for(const t of data.trials) {
      expect(t.complete).toBe(!orderAt(line,data,t.scenario).lanes.join("").includes("00"));
      expect(t.observations[1]).toBeCloseTo(9048,6);
    }
  },15000);

  it("counts drift as uncertainty even on a successful shift",()=>{
    const data=study(line,{schedules:{...press,prefix:[1,0,1]},finer:true,maxDrift:0});
    expect(data.schedules?.uncertain).toContain(0);
    expect(describeOrder(data,orderAt(line,data,0)).change).toBe("uncertain");
    expect(data.confirmed).toBe(false);
  });

  it("keeps the original as the only design when no controller is nominated",()=>{
    const data=study(line,{schedules:{...press,candidate:undefined,prefix:[1,1,1,1]}});
    expect(data.schedules?.designs).toHaveLength(1);
    expect(data).toMatchObject({selected:0,confirmed:false,improved:false,safe:false});
    expect(data.trials[0]).toMatchObject({complete:true});
    expect(repeating(data,"test")).toBeUndefined();
  });

  it("exports compact ordinals for mixed timed, repeated and conditional commands",async()=>{
    const data=shifts();
    const packet=await evidence(line,evaluate(line),data);
    expect(packet).toMatchObject({format:"fabric1.evidence.v7",timing:{base:"fabric1.evidence.v8"},
      schedules:{orders:16,actions:line.network!.actions.length,spacing:20,finer:true}});
    const s=packet.schedules!;
    expect(s.lead.slice(4).map(t=>t[2])).toEqual([null,null]);
    expect(s.streams.map(l=>l.batches.length)).toEqual([4,4]);
    const strings:string[]=[];
    JSON.stringify(packet,(_key,v)=>{if(typeof v==="string") strings.push(v); return v;});
    expect(strings.join(" ")).not.toMatch(/ram|together|feeders|left\.fixture|pair transferred|excess energy/i);
    const corrupt=structuredClone(data);
    corrupt.trials[0].timing![0][1]=0;
    expect(()=>replayTimedCase(line,corrupt,0)).toThrow(/did not reproduce/);
  },15000);
});
