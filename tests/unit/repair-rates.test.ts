// @vitest-environment node
import {describe,it,expect} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {inferenceService} from "@/domain/studio/examples/inference";
import {incident} from "@/domain/studio/repairs/example";
import {indexModel} from "@/domain/studio/repairs/model";
import {identify} from "@/domain/studio/repairs/advice";
import {planRepairs} from "@/domain/studio/repairs/agent";
import {interval} from "@/domain/studio/repairs/rates/confidence";
import {clockExample} from "@/domain/studio/repairs/rates/example";
import {reviewRates} from "@/domain/studio/repairs/rates/review";
import {history} from "@/domain/studio/repairs/rates/history";
import {checkClocks,tallyClocks,type Log} from "../../integrations/fabric1/clocks.mjs";

const hour=3600000,request="frq_"+"a".repeat(64);
const simple:Log={format:"fabric1.clock-log.v1",basis:"observed",request,sizes:[1,1],crews:1,
  duration:8*hour,split:6*hour,initial:"UU",changes:[
    [hour,0,"R"],[2*hour,1,"Q"],[3*hour,0,"?"],[3*hour,1,"R"],[4*hour,0,"U"],
    [5*hour,1,"U"],[6*hour,1,"R"],[7*hour,1,"U"]]};
const a=assemble(inferenceService()),spec=incident(),x=indexModel(a,"",spec);
const sum=(rows:number[][])=>rows.reduce((s,v)=>s.map((n,i)=>n+v[i]),[0,0,0,0,0,0]);

describe("component histories and local summaries",()=>{
  it("censors gaps, counts the split exit in fit and keeps a later completion out of training",async()=>{
    const d=await tallyClocks(simple);
    expect(d.fit).toEqual([[3*hour,0,2*hour,hour,1,0],[3*hour,hour,2*hour,0,2,1]]);
    expect(d.test).toEqual([[2*hour,0,0,0,0,0],[hour,0,hour,0,0,1]]);
    expect(await checkClocks(d,request)).toEqual(d);
    expect(d.peak).toBe(1);
    expect(d.coincident).toBe(0);
    expect(d).not.toHaveProperty("initial");
    expect(d).not.toHaveProperty("parts");
    expect(typeof d.changes).toBe("number");
    expect(JSON.stringify(d)).not.toContain("UU");
    await expect(checkClocks({...d,crews:2},request)).rejects.toThrow(/changed/);
    await expect(checkClocks({...d,external_action_authorized:true},request)).rejects.toThrow();
    await expect(checkClocks({...d,summary:{token:"secret"}},request)).rejects.toThrow();
    await expect(checkClocks({...d,peak:0},request)).rejects.toThrow(/crew/);
    await expect(checkClocks(d,"frq_"+"b".repeat(64))).rejects.toThrow();
  });
  it("checks every simultaneous transition together, catches tied exits and does not count preemption as recovery",async()=>{
    const d=await tallyClocks({...simple,duration:6,split:5,initial:"QR",changes:[
      [1,0,"R"],[1,1,"Q"],[2,0,"Q"],[2,1,"R"],[3,1,"U"],[4,0,"R"],[6,0,"U"],[6,1,"Q"]]});
    expect(d.peak).toBe(1);
    expect(d.coincident).toBe(2);
    expect(d.fit).toEqual([[0,3,2,0,0,0],[2,1,2,0,0,1]]);
    expect(d.test).toEqual([[0,0,1,0,0,1],[1,0,0,0,1,0]]);
    await expect(checkClocks(d,request)).resolves.toEqual(d);
  });
  it("rejects impossible transfers, noncanonical order and accidental private fields",async()=>{
    for(const bad of [{initial:"Ux"},{initial:"U"},{split:0},{duration:simple.split},{basis:"real"},
      {request:request+"0"},{sizes:[1,0]},{user:"private"},{changes:[[1,0,"U"]]},{changes:[[1,2,"?"]]},
      {changes:[[1,0,"R"],[1,1,"R"]]},{changes:[[2,0,"?"],[1,1,"Q"]]},{changes:[[1,1,"Q"],[1,0,"?"]]},
      {changes:[[2,0,"Q"],[2,0,"R"]]},{changes:[[1,0,"Q"],[2,0,"U"]]},{changes:[[1.2,0,"?"]]},
      {changes:[[0,0,"Q"]]},{changes:[[1,1,"R",false]]},{changes:[[8*hour+1,1,"Q"]]}])
      await expect(tallyClocks({...simple,...bad})).rejects.toThrow();
  });
  it("reconciles every member, including tiny intervals and unequal end bands",async()=>{
    const example=clockExample(request);
    for(const log of [example,simple,{...simple,duration:2,split:1,changes:[]},
      {...simple,duration:93,split:92,changes:[]},{...simple,duration:91,split:1,changes:[]},
      {...simple,duration:119,split:17,changes:[[17,0,"R"],[119,0,"U"]] as Log["changes"]}]){
      const {bins}=history(log),members=Array.from(log.initial,(_,i)=>history(log,i).bins);
      const d=await tallyClocks(log);
      bins.forEach(({from,to,values},i)=>{
        expect(to).toBeGreaterThan(from);
        expect(values).toEqual(sum(members.map(row=>row[i].values)));
        expect(values.slice(0,4).reduce((a,b)=>a+b)).toBe((to-from)*log.initial.length);
      });
      for(const test of [false,true])expect(sum(bins.filter(b=>b.test===test).map(b=>b.values))).toEqual(sum(test?d.test:d.fit));
    }
    expect(()=>history(simple,2)).toThrow();
  });
});

describe("time-uniform rate estimates",()=>{
  it("keeps the true exposure denominator, including a finite upper bound after zero events",()=>{
    expect(interval(0,0,2,.95)).toEqual({low:0,high:null,rate:null});
    const empty=interval(0,1000,12,.95);
    expect(empty.high).toBeCloseTo(.007026323215624,13);
    expect(empty.low).toBe(0);
    expect(empty.rate).toBe(0);
    for(const [n,h] of [[1,1/3600000],[2,10],[114,345.46274],[100000,16800000],[3,8760]]){
      const regular=interval(n,h,2,.95),stronger=interval(n,h,48,.99);
      expect(stronger.rate).toBe(n/h);
      expect(stronger.low).toBeLessThan(regular.low);
      expect(regular.low).toBeLessThan(n/h);
      expect(regular.high).toBeGreaterThan(n/h);
      expect(stronger.high).toBeGreaterThan(regular.high!);
    }
    expect(()=>interval(1,0,1,.95)).toThrow();
    expect(()=>interval(-1,1,1,.95)).toThrow();
    expect(()=>interval(1,1,49,.95)).toThrow();
  });
  it("retains input assumptions with no exits and reports no confidence at zero exposure",async()=>{
    const {ref}=await identify(a,"",x);
    const blank={...clockExample(ref),initial:"U".repeat(9)+"?",changes:[]};
    const {candidate,groups,summary}=await reviewRates(x,ref,await tallyClocks(blank));
    expect(candidate).toEqual(spec);
    expect(summary).toMatchObject({retained:12,validation:"unchanged",gain:null});
    expect(groups[0].failures).toMatchObject({rate:0,keep:"no events",candidate:.01});
    expect(groups[0].repairs).toMatchObject({rate:null,keep:"unobserved",high:null});
    expect(groups.at(-1)?.unknown).toBe(1440);
    expect(groups.at(-1)?.failures.hours).toBe(2880);
  });
  it("separates later evidence from rate selection, even after a regime change",async()=>{
    const {ref}=await identify(a,"",x);
    const [stable,drift]=await Promise.all([false,true].map(async late=>{
      const receipt=await tallyClocks(clockExample(ref,late));
      return reviewRates(x,ref,receipt);
    }));
    expect(stable.evidence.reference).not.toEqual(drift.evidence.reference);
    expect(stable.evidence.fit).toEqual(drift.evidence.fit);
    expect(stable.candidate).toEqual(drift.candidate);
    expect(stable.summary).toMatchObject({flagged:5,validation:"candidate",changed:12,clocks:12,
      fit:{gap:24,failures:815,repairs:811},test:{repairs:394,failures:392}});
    expect(stable.summary.gain).toBeCloseTo(128.894581129,7);
    expect(drift.summary.validation).toBe("baseline");
    expect(drift.summary.gain).toBeCloseTo(-160.879186603,7);
    expect(stable.groups[3].repairs).toMatchObject({n:114,hours:345.46274,finding:"lower",baseline:.5});
    expect(stable.groups[3].repairs.low).toBeCloseTo(.210653160476,11);
    expect(stable.groups[3].repairs.high).toBeCloseTo(.487630269506,11);
  });
  it("reports impossible and incomplete validation instead of leaking a nonfinite score",async()=>{
    const spec=incident();
    spec.groups[0].failPerHour=0;
    const reduced=indexModel(a,"",spec),{ref}=await identify(a,"",reduced);
    const base={...clockExample(ref),duration:hour*12,split:hour*6};
    const compare=async(changes:Log["changes"])=>(await reviewRates(reduced,ref,await tallyClocks({...base,changes}))).summary;
    const impossible=await compare([[9*hour,0,"Q"]]);
    expect(impossible).toMatchObject({validation:"both impossible",gain:null});
    const improved=await compare([[hour,0,"Q"],[2*hour,0,"?"],[4*hour,0,"U"],[7*hour,0,"R"]]);
    expect(improved).toMatchObject({validation:"baseline impossible",gain:null});
    const missing=await compare([[hour,0,"Q"]]);
    expect(missing).toMatchObject({validation:"incomplete",gain:null});
  });
  it("pins compact reviews to a specific grouped model and validates the draft by replay",async()=>{
    const {ref}=await identify(a,"",x),clocks=await tallyClocks(clockExample(ref));
    const base={preset:"inference",expected:ref};
    const invoke=(show:string,extra={})=>planRepairs(a,{...base,clocks,show,...extra});
    const layout=await planRepairs(a,{show:"rate-layout",...base},4,1);
    expect(layout).toMatchObject({request:ref,items:[{group:"east",start:4,size:3}],next:5});
    const decision=await invoke("rate-review");
    expect(decision).toMatchObject({flagged:5,validation:"candidate",external_action_authorized:false});
    expect(JSON.stringify(decision)).not.toContain("changes");
    const estimates=await invoke("rate-estimates",{coverage:.99});
    expect(estimates).toMatchObject({coverage:.99,total:6});
    const draft=await invoke("rate-draft");
    if(!("candidate" in draft)||typeof draft.candidate!=="string"||!Array.isArray(draft.items))throw Error();
    const revised=incident();
    for(const item of draft.items){
      if(!("failPerHour" in item))throw Error();
      const target=revised.groups.find(g=>g.id===item.id);
      if(!target)throw Error();
      Object.assign(target,item);
    }
    expect(await planRepairs(a,{spec:revised,expected:draft.candidate})).toMatchObject({ref:draft.candidate});
    await expect(invoke("rate-review",{clocks:clockExample(ref)})).rejects.toThrow();
    await expect(invoke("quote")).rejects.toThrow();
    await expect(invoke("rate-review",{coverage:.5})).rejects.toThrow();
    await expect(invoke("rate-layout")).rejects.toThrow();
    await expect(invoke("rate-review",{expected:"frq_"+"1".repeat(64)})).rejects.toThrow();
    await expect(invoke("rate-review",{clocks:{...clocks,sizes:[5,5]}})).rejects.toThrow();
    await expect(invoke("rate-review",{clocks:undefined})).rejects.toThrow();
    await expect(planRepairs(a,{preset:"inference",show:"rate-layout"})).rejects.toThrow();
  });
});
