import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { example } from "@/domain/studio/examples";
import { examples } from "@/domain/studio/choice/examples";
import { read, type Model, type Plan } from "@/domain/studio/choice/grid";
import { assess, createDesk, study, transferable, verify } from "@/domain/studio/choice/study";
import { observe } from "@/domain/studio/choice/policy";
import { inspectChoice } from "@/domain/studio/choice/agent";
import { rowsCSV, transfer } from "@/domain/studio/choice/export";

const a=assemble(example("drift"));
const preset=(key:string)=>read(examples(a).find(c=>c.key===key)!.plan);
const system=(name="sensors")=>preset(name) as Model;
const service=()=>preset("service") as Extract<Plan,{kind:"grid"}>;

describe("a policy built from installed systems",()=>{
  it("pays for observations only when still helpful, reports deadlines and never applies a setting",async()=>{
    const before=JSON.stringify(a.book);
    const progress:number[]=[],run=createDesk();
    const {result, reused}=await run(a,system(),n=>progress.push(n.done));
    expect(reused).toBe(false);
    expect(progress).toEqual(Array.from({length:12},(_,i)=>i+1));
    const {decision:d,record}=result;
    expect(record).toMatchObject({checks:12,conditions:4,options:3,status:"ready",lower:10,upper:10,
      fixed:{action:"both",worst:90},minimumWait:5,external_action_authorized:false});
    expect(record.points.map(x=>[x.wait,x.worst])).toEqual([[0,90],[3,35],[5,10]]);
    expect(d.ledger.map(x=>[x.action,x.loss,x.wait])).toEqual([
      ["both",5,3],["both",5,3],["rightOnly",10,5],["standard",10,5]]);
    expect(result.cases![0][0].some(t=>t.status==="violation"&&t.by!==null)).toBe(true);
    const r=observe(d,[]);
    expect(r).toMatchObject({status:"read",probe:"left",cost:2,delay:3});
    const leg={probe:"left",value:"slow",elapsed:1};
    expect(observe(d,[leg])).toMatchObject({status:"review",action:"both",elapsed:1});
    expect(observe(d,[leg,leg])).toMatchObject({status:"hold",reason:"unexpected"});
    expect(observe(d,[{...leg,probe:"right"}])).toMatchObject({status:"hold",reason:"unexpected"});
    expect(observe(d,[{...leg,value:"constructor"}])).toMatchObject({status:"hold",reason:"unknown"});
    expect(observe(d,[{...leg,elapsed:4}])).toMatchObject({status:"hold",reason:"late"});
    const fast={...leg,value:"fast"};
    expect(observe(d,[fast])).toMatchObject({status:"read",probe:"right"});
    expect(observe(d,[fast,{probe:"right",value:"slow",elapsed:2}]))
      .toMatchObject({status:"review",action:"rightOnly",spent:5,elapsed:3});
    result.cases![0][0][0].status="safe";
    const short=await run(a,system("deadline"));
    expect(short.reused).toBe(true);
    expect(short.result.record).toMatchObject({upper:35,status:"hold",minimumWait:5});
    expect(observe(short.result.decision,[])).toMatchObject({status:"hold",reason:"policy"});
    expect(short.result.record).toEqual((await assess(a,system("deadline"))).record);
    expect(JSON.stringify(a.book)).toBe(before);
  },30000);
  it("keeps unresolved limits out of the policy, refreshes altered settings and binds the original model",async()=>{
    const run=createDesk(),coarse=system("coarse");
    const {result:r}=await run(a,coarse);
    expect(r.record).toMatchObject({status:"open",open:7,lower:0,upper:null});
    expect(transferable(r)).toBe(false);
    expect(()=>transfer(r)).toThrow(/Resolve all limits/);
    const cheap=structuredClone(coarse);
    cheap.alternatives[2].cost=4;cheap.probes.left.cost=9;
    expect((await run(a,cheap)).reused).toBe(true);
    cheap.alternatives[2].settings["left.x.decay"]=1;
    expect((await run(a,cheap)).reused).toBe(false);
    cheap.axes[0].settings[1]=.8;
    expect((await run(a,cheap)).reused).toBe(false);
    cheap.horizon="forever";
    expect((await run(a,cheap)).reused).toBe(false);
    const other=assemble({...a.book,seed:a.book.seed===41?42:41});
    expect((await run(other,cheap)).reused).toBe(false);
    await expect(verify(other,JSON.stringify(r.record))).rejects.toThrow(/matching system/);
  },30000);
  it("enforces the total solve budget and rejects contradictory mappings",()=>{
    const p=system();
    p.trial.intervals=4096;
    expect(()=>study(a,p)).toThrow(/budget|intervals/i);
    const bad=system();
    bad.axes[0].settings[1]=bad.axes[0].settings[0];
    expect(()=>read(bad)).toThrow(/distinct settings/);
    const overlap=system();
    overlap.alternatives[1].settings[overlap.axes[0].path]=1;
    expect(()=>read(overlap)).toThrow(/one source/);
    const repeated=system();
    repeated.trial.settings[repeated.axes[0].path]=1;
    expect(()=>read(repeated)).toThrow(/one source/);
    const wrong=system();
    wrong.axes[0].path="missing.control";
    expect(()=>study(a,wrong)).toThrow();
  });
});

describe("matched finite decision grids",()=>{
  it("replays a hidden shift without leaking it into the tree, normalizes order and checks every exported receipt field",async()=>{
    const p=service();
    const r=await assess(a,p);
    expect(r.record).toMatchObject({conditions:8,status:"ready",lower:10,upper:10,fixed:{action:"reserve",worst:94}});
    expect(JSON.stringify(r.record.tree)).not.toContain("shift");
    for(let i=0;i<8;i+=2)expect(r.decision.ledger[i].history).toEqual(r.decision.ledger[i+1].history);
    const raw=JSON.stringify(r.record);
    expect((await verify(a,raw)).record).toEqual(r.record);
    p.problem.rows.reverse();
    expect((await assess(a,p)).record).toEqual(r.record);
    for(const edit of [{upper:9},{witness:56},{tree:null},{external_action_authorized:true},{foo:true}]){
      await expect(verify(a,JSON.stringify({...r.record,...edit}))).rejects.toThrow(/differs/);
    }
    await expect(verify(a,raw.replace("{",'{"upper":10,'))).rejects.toThrow(/differs/);
    const packet=JSON.parse(transfer(r));
    expect(packet.expected).toBe(r.record.expected);
    expect(packet.evidence.ledger).toHaveLength(8);
    const lines=rowsCSV(r).trim().split("\r\n");
    expect(lines).toHaveLength(25);
    expect(lines[0]).toContain("condition.volume");
    expect(lines.every(row=>row.split(",").length===lines[0].split(",").length)).toBe(true);
    expect((await assess(a,preset("blind"))).record).toMatchObject({upper:94,lower:94,status:"hold"});
  });
  it("checks sparse, invalid, duplicate and out-of-budget inputs before deciding",()=>{
    const edits:((p:ReturnType<typeof service>)=>unknown)[]=[
      p=>p.problem.rows.pop(),p=>p.problem.rows[0].at=[1,1,1],p=>p.problem.rows[0].at[0]=6,
      p=>p.problem.rows[0].values.review.pop(),p=>delete p.problem.rows[0].values.triage,
      p=>p.problem.rows[0].values.review[0]=null,p=>p.problem.axes[1].name="volume",
      p=>p.probes.shift={cost:1,delay:4},p=>p.probes.volume.cost=-1,p=>p.max_wait=.5,
      p=>p.problem.alternatives[0]="toString",p=>p.problem.id="=CMD",p=>p.problem.regret=2**52,
      p=>p.problem.axes[0].levels=["low","low"],p=>p.problem.axes[0].levels=["lo","__proto__"],
      p=>p.problem.axes[0].levels=["lo","constructor"],p=>p.problem.limits.push("lateness"),
      p=>p.problem.rows[0].values.triage[1]=1.1,p=>p.problem.rows[0].values.triage[0]=Infinity
    ];
    for(const edit of edits){
      const p=service();edit(p);
      expect(()=>read(p)).toThrow();
    }
    expect(()=>read("é".repeat(524289))).toThrow(/1 MiB/);
    const axes=Array.from({length:8},(_,i)=>({name:"d"+i,levels:["a","b","c","d"],observable:true}));
    const p=service();p.problem.axes=axes;
    expect(()=>read(p)).toThrow(/4,096/);
  });
  it("pages the agent audit separately from live observations and rejects changed inputs",async()=>{
    const menu=await inspectChoice(a,{show:"cases"},0,2);
    expect(menu).toMatchObject({total:5,next:2});
    const head=await inspectChoice(a,{case:"service"});
    if(!("expected" in head))throw Error("missing policy ID");
    const root={case:"service",expected:head.expected};
    const read=(show:string,options:object={})=>inspectChoice(a,{...root,show,...options},0,2);
    expect(JSON.stringify(head).length).toBeLessThan(740);
    expect(await read("conditions")).toMatchObject({total:8,next:2});
    expect(await read("readings")).toMatchObject({total:3,next:2});
    expect(await read("start")).toMatchObject({total:2});
    expect(await read("frontier")).toMatchObject({total:3,next:2});
    expect(await read("options",{row:4})).toMatchObject({total:3,row:4});
    expect(await read("cell",{row:4,option:2})).toMatchObject({name:"reserve",state:"clear",total:2});
    expect(await read("trace",{row:0})).toMatchObject({audit_only:true,trace:{action:"triage"}});
    expect(await read("next")).toMatchObject({next:{status:"read",probe:"scope"}});
    await expect(read("next",{row:0})).rejects.toThrow();
    await expect(read("next",{option:0})).rejects.toThrow();
    await expect(read("cell",{row:11})).rejects.toThrow();
    await expect(read("cell",{case:"blind"})).rejects.toThrow(/changed/);
    await expect(read("trial")).rejects.toThrow(/continuous/);
    await expect(inspectChoice(a,{show:"next",case:"service"})).rejects.toThrow(/expected/);
    await expect(inspectChoice(a,{show:"summary",case:"service",plan:service()})).rejects.toThrow();
  });
});
