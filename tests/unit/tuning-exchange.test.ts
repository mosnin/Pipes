import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {applySettings} from "@/domain/studio/composition";
import {evaluate} from "@/domain/studio/evaluate";
import {releaseId} from "@/domain/studio/release";
import {type Request,challenges,dimensions,schema} from "@/domain/studio/tuning/bounds";
import {craneGrid,craneStudy,dispatchGrid,dispatchLimit,dispatchFocus,packingStudy} from "@/domain/studio/tuning/examples";
import {designNames,tune} from "@/domain/studio/tuning/search";
import {metrics} from "@/domain/studio/tuning/metrics";
import {challenge,product} from "@/domain/studio/tuning/exchange";
import {originals} from "@/domain/studio/tuning/validation";
import {recheck,exportReview} from "@/domain/studio/tuning/replay";
import {inspectTuning,saveTuning} from "@/domain/studio/tuning/agent";

const fleet=()=>assemble(example("regulator"));
const short:Request={...dispatchLimit,challenge:{...dispatchLimit.challenge!,refinements:1}};
const expanded=(s:Request)=>{
  const a=fleet(),b=schema.parse(s),d=dimensions(a,b);
  return product(a,b,d,challenges(a,b,d));
};

describe("design challenge product",()=>{
  it("separates a cheap plan from a concise review and its exact receipt",async()=>{
    const a=fleet(),request=dispatchLimit;
    const plan=await inspectTuning(a,{request,show:"plan"});
    expect(plan).toEqual({status:"planned",budget:128,search:70,reserved:58,revisions:2,canRevise:true,
      replays:20,grid:8,scenarios:0,checks:2,design:1,heldOut:1});
    expect(plan.expected).toBeUndefined();
    const brief=await inspectTuning(a,{request,show:"brief"});
    expect(brief).toMatchObject({status:"eligible",noDecay:10,growing:10,added:[7,3],spent:124,screening:15,
      revisions:[{slot:7,miss:expect.any(Number)},{slot:3,miss:expect.any(Number)}],decayIssue:expect.stringContaining("growing")});
    expect(JSON.stringify(brief).length).toBeLessThan(1024);
    expect(JSON.stringify(brief)).not.toContain("Unequal reports");
    await expect(inspectTuning(a,{request,show:"plan",expected:brief.expected})).rejects.toThrow(/no review/);
    for(const targets of [[{goal:1,max:2}],[{goal:0,min:2}],[{goal:3,max:3}]])
      await expect(inspectTuning(a,{request:{...request,targets},show:"plan"})).rejects.toThrow(/relax|range|measurements/);
    await expect(inspectTuning(a,{request:{...request,reserved:[]},show:"plan"})).rejects.toThrow(/reserved/);
  },140000);
  it("includes interactions, drops the base once and keeps a stable declared ordering",()=>{
    const rows=expanded(dispatchGrid);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toEqual({slot:0,name:"Grid 1",changes:{"west.monitor.start":-.25}});
    expect(rows[3].changes).toEqual({"east.monitor.start":-.25,"west.monitor.start":-.25});
    expect(rows[7].changes).toEqual({"east.monitor.start":-.5,"west.monitor.start":-.5});
    expect(expanded(dispatchFocus)).toHaveLength(4);
    expect(expanded({...dispatchFocus,challenge:undefined})).toEqual([]);
  });
  it("excludes overlap with an entire shared family, the design inputs or the held test",async()=>{
    const at={name:"Unused",values:[{path:"east.queue.start",value:1.2}]};
    const grid=(path:string,...values:number[])=>({factors:[{path,values}]});
    for(const challenge of [grid("west.monitor.start",0),grid("east.queue.start",1.2),
      grid("west.monitor.start",.2,.2),grid("west.monitor.start",Infinity),
      grid("gain",9),grid("absent",2),grid("east.monitor.start",...Array.from({length:17},(_,i)=>i+1)),
      {factors:[{path:"west.monitor.start",values:[0,.4]},{path:"west.monitor.start",values:[.3]}]},
      {factors:dispatchGrid.challenge!.factors,refinements:5},
      {factors:[{path:"east.monitor.start",values:[0,.1,.2,.3,.4]},
        {path:"west.monitor.start",values:[0,.1,.2,.3,.4]}]}]){
      expect(()=>expanded({...dispatchGrid,reserved:[at],challenge})).toThrow();
    }
    const overlap={name:"Elsewhere",values:[{path:"west.monitor.start",value:-.25},{path:"east.monitor.start",value:-.25}]};
    expect(()=>expanded({...dispatchGrid,reserved:[overlap]})).toThrow(/duplicates/);
    expect(()=>expanded({...dispatchGrid,design:[overlap]})).toThrow(/duplicates/);
    expect(()=>expanded({...dispatchGrid,reserved:[]})).toThrow(/reserved/);
    expect(()=>expanded({...dispatchGrid,reserved:[{...at,name:"grid 1"}]})).toThrow(/Rename/);
    await expect(tune(assemble(example("packing")),{...packingStudy,challenge:grid("west.check.limit",7),
      reserved:[at]})).rejects.toThrow();
    expect(()=>expanded({...dispatchGrid,settings:[{path:"east.monitor.start",up:.1,down:.1,together:true}],
      challenge:grid("west.pool.start",1)})).toThrow(/separate/);
  });
  it("pays for each original just once and never retains its entire trajectory",()=>{
    const a=fleet(),points=expanded(dispatchGrid),get=originals(a);
    const p=points[4];
    const record=get(p.name,p.changes);
    expect(record.readings).toEqual(evaluate(a,p.changes).readings);
    expect(record).not.toHaveProperty("run");
    expect(get(p.name,p.changes)).toBe(record);
    expect(originals(a)(p.name,p.changes)).not.toBe(record);
    const bad=[{name:"Invalid",changes:{"east.pool.tau":0},slot:0}];
    const result=challenge(get,a,bad,[],"ready");
    expect(result.decision).toBe("invalid");
    expect(result.rows[0].issue).toBeTruthy();
  });
});

describe("counterexample refinement",()=>{
  for(const [id,name,s,added,status] of [
    ["regulator","wide",dispatchLimit,[7,3],"eligible"],
    ["regulator","corners",dispatchFocus,[3,0],"eligible"],
    ["regulator","joint",dispatchGrid,[7],"eligible"],
    ["regulator","stopped",short,[7],"held"],
    ["crane","grid",craneGrid,[3],"eligible"]
  ] as const)it("reproduces the "+name+" scenario and independently replays each design",async()=>{
    const a=assemble(example(id)),source=await releaseId(a.book);
    const {report:r,book}=await tune(a,s);
    expect(r.status).toBe(status);
    expect(!!book).toBe(status==="eligible");
    expect(r.source).toBe(source);
    expect(await releaseId(a.book)).toBe(source);
    const e=r.exchange!;
    expect(e.added).toEqual(added);
    expect(e.passes).toHaveLength(added.length+1);
    expect(e.screened+e.searched).toBe(r.used);
    expect(r.reserved).toBe(4+6*(e.points.length+1));
    expect(r.used+r.reserved).toBeLessThanOrEqual(128);
    const packet=metrics(r);
    expect(packet).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/tuning-"+name+".json","utf8")));
    expect(packet.external_action_authorized).toBe(false);
    expect(JSON.stringify(packet)).not.toMatch(/ftn_|gain|payload|policy|east|west|Grid /);
    expect(designNames(r)).toEqual(["Base",...added.map(i=>e.points[i].name)]);
    let charge=0;
    for(const [j,p] of e.passes.entries()){
      expect(p.training).toEqual(added.slice(0,j));
      expect(p.conditions.map(x=>x.slot)).toEqual([-1,...p.training]);
      const changes=Object.fromEntries(r.axes.flatMap((x,k)=>p.deltas[k]===0?[]:x.members.map(m=>[m.path,m.value+p.deltas[k]])));
      const candidate=assemble(applySettings(a,changes));
      expect(await releaseId(candidate.book)).toBe(p.candidate);
      const expected=e.points.filter(pt=>!p.training.includes(pt.slot)).map(pt=>pt.slot);
      if(p.response.rows.length)expect(p.response.rows.map(x=>x.slot)).toEqual(expected);
      if(j<added.length){
        const ranked=p.response.rows.slice().sort((a,b)=>b.score!-a.score!);
        expect(ranked[0].misses).toBeGreaterThan(0);
        expect(p.response.promote).toBe(ranked[0].slot);
      }
      for(const row of [...p.conditions,...p.response.rows]){
        const point=e.points[row.slot];
        const y=evaluate(candidate,point?.changes??{}).readings;
        expect(row.value).toBe(y[row.goal!].value);
        expect(row.misses).toBe(y.filter(x=>x.pass===false).length);
      }
      charge+=(1+j)*(1+p.proposals)+p.slopes+p.response.rows.length;
    }
    expect(charge).toBe(r.used);
    if(name==="wide"){
      expect(charge+r.reserved).toBe(124);
      expect(r.validation.cases).toHaveLength(20);
      expect(r.validation.findings).toHaveLength(40);
    }
    if(name==="joint"){
      const first=e.passes[0].response.rows;
      for(const i of [0,1,2,5])expect(first[i].misses).toBe(0);
      expect(first[7].value).toBeCloseTo(2.338695,5);
    }
    if(name==="stopped"){
      expect(r.draft).toBeUndefined();
      expect(r.blocked).toMatch(/Grid 4/);
      expect(r.validation.cases.filter(c=>c.issue)).toHaveLength(2);
    }
  },160000);
  it("keeps reserved evidence out of every earlier choice and enforces its final failure",async()=>{
    const a=fleet(),first=await tune(a,dispatchGrid);
    const different={...dispatchGrid,reserved:[{name:"Beyond",values:[{path:"east.queue.start",value:2}]}]};
    const next=await tune(a,different);
    expect(next.report.exchange).toEqual(first.report.exchange);
    expect(next.report.frozen).toBe(first.report.frozen);
    expect(next.report.expected).not.toBe(first.report.expected);
    expect(next.report.blocked).toMatch(/Beyond/);
    expect(next.book).toBeUndefined();
  },140000);
  it("does not issue a patch after a partial correction and never trusts the pass selection in an upload",async()=>{
    const a=fleet();
    const {report:r}=await tune(a,short);
    expect(r.edition).toBe("fabric1.tuning.v2");
    expect((await recheck(a,exportReview(r))).report.expected).toBe(r.expected);
    await expect(saveTuning(a,{request:short,expected:r.expected})).rejects.toThrow(/Grid 4/);
    await expect(inspectTuning(a,{request:short,show:"patch",expected:r.expected})).rejects.toThrow(/Grid 4/);
    r.exchange!.passes[0].response.promote=4;
    await expect(recheck(a,exportReview(r))).rejects.toThrow(/fresh/);
  },150000);
  it("pages one screen at a time and requires the matching read before a draft",async()=>{
    const a=fleet();
    const request=dispatchFocus,short={request};
    const record=await inspectTuning(a,short);
    const checked={...short,expected:record.expected};
    expect(record).toMatchObject({status:"eligible",passes:3,grid:4,added:[3,0]});
    expect(await inspectTuning(a,{...checked,show:"passes"},1,1)).toMatchObject({next:2,total:3,rows:[{pass:2,promote:0}]});
    expect(await inspectTuning(a,{...checked,show:"screen"},0,1)).toMatchObject({next:1,rows:[{pass:1,slot:-1,role:"design"}]});
    expect(await inspectTuning(a,{...checked,show:"grid"},0,1)).toMatchObject({next:1,rows:[{slot:0,addedAfter:2,held:false}]});
    const answer=await inspectTuning(a,{...checked,show:"patch"});
    if(!("patch" in answer))throw Error("No patch");
    expect(await releaseId(await saveTuning(a,answer.patch.tuning))).toBe(answer.draft);
    await expect(saveTuning(a,{...checked,request:dispatchGrid})).rejects.toThrow(/changed/);
  },210000);
  it("can run without refinement, or require every replay even when no grid screen fits",async()=>{
    const first=await tune(assemble(example("crane")),craneStudy);
    expect(first.report.edition).toBe("fabric1.tuning.v1");
    expect(first.report.exchange).toBeUndefined();
    expect(exportReview(first.report)).not.toContain("exchange");
    expect(metrics(first.report).format).toBe("fabric1.tuning-metrics.v1");
    const r=await tune(fleet(),{...dispatchGrid,challenge:{...dispatchGrid.challenge!,refinements:0}});
    expect(r.report.status).toBe("held");
    expect(r.report.exchange!.passes).toHaveLength(1);
    expect(r.report.exchange!.screened).toBe(0);
    expect(r.report.validation.cases).toHaveLength(20);
    expect(r.book).toBeUndefined();
  },140000);
});

describe("finite targets and full-system feedback",()=>{
  it("finds growth outside the 24-hour simulation and changes the shared dispatch gain",async()=>{
    const a=fleet(),focused=await tune(a,dispatchLimit);
    expect(focused.report.status).toBe("eligible");
    expect(focused.report.validation.cases.every(c=>!c.issue)).toBe(true);
    expect(focused.report.stability?.cases).toHaveLength(10);
    for(const c of focused.report.stability!.cases)expect(c.after.counts).toEqual({growing:2,decaying:4,axis:0});
    const request={...dispatchLimit,stability:"required"};
    const {book,report:r}=await tune(a,request);
    expect(r.deltas).toEqual([-3]);
    expect(assemble(book!).controls.get("gain")).toBe(7);
    expect(r.status).toBe("eligible");
    expect(r.unstable).toMatch(/growing/);
    expect(r.attempts.some(p=>p.issue?.includes("growing"))).toBe(true);
    expect(r.stability!.cases).toHaveLength(10);
    expect(r.stability!.blocks).toBeLessThan(r.stability!.checked);
    for(const c of r.stability!.cases){
      expect(c.before.counts?.growing).toBe(2);
      expect(c.after.counts).toEqual({growing:0,decaying:6,axis:0});
    }
    expect(r.validation.cases.every(c=>!c.issue)).toBe(true);
    expect(r.used+r.reserved).toBe(71);
    expect(metrics(r)).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/tuning-decay.json","utf8")));
    expect(await inspectTuning(a,{request,show:"stability"},1,1)).toMatchObject({
      total:10,next:2,rows:[{after:{counts:{decaying:6,growing:0,axis:0}}}]});
    await expect(saveTuning(a,{request,expected:focused.report.expected})).rejects.toThrow(/changed/);
  },220000);

  it("stabilizes an already passing system and rejects a merely persistent mode",async()=>{
    const a=assemble(applySettings(fleet(),{gain:8}));
    expect(evaluate(a).passed).toBe(2);
    const observe={settings:[{path:"gain",down:2,up:0}],stability:"observe"};
    const reading=await tune(a,observe);
    expect(reading.report.status).toBe("unchanged");
    expect(reading.report.stability?.cases[0].after.counts?.axis).toBe(2);
    const repaired=await tune(a,{...observe,stability:"required"});
    expect(repaired.report.status).toBe("eligible");
    expect(repaired.report.unstable).toMatch(/imaginary axis/);
    expect(repaired.report.stability?.cases[0].after.counts?.decaying).toBe(6);
    expect(assemble(repaired.book!).controls.get("gain")).toBeLessThan(8);
    expect(metrics(reading.report)).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/tuning-axis.json","utf8")));
    expect(metrics(repaired.report)).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/tuning-recover.json","utf8")));
    const blocked=await tune(a,{settings:[{path:"gain",down:0,up:.1}],stability:"required",rounds:2});
    expect(blocked.report.status).toBe("held");
    expect(blocked.book).toBeUndefined();
    expect(blocked.report.blocked).toMatch(/imaginary axis/);
    expect(metrics(blocked.report)).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/tuning-persistent.json","utf8")));
  },145000);

  it("keeps unsupported nonlinear equations outside the required decay gate",async()=>{
    const r=await tune(assemble(example("crane")),{...craneStudy,stability:"required",rounds:1});
    expect(r.report.status).toBe("held");
    expect(r.report.stability!.blocked).toBeTruthy();
    expect(r.report.stability!.cases[0].after.counts).toBeUndefined();
    expect(metrics(r.report)).toEqual(JSON.parse(readFileSync("connectors/mlflow/examples/tuning-unsupported.json","utf8")));
    expect(r.book).toBeUndefined();
    expect(r.report.edition).toBe("fabric1.tuning.v2");
  },140000);
});
