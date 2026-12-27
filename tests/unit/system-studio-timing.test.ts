import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { extract } from "@/domain/studio/composition";
import { editDefinition } from "@/domain/studio/editing";
import { evaluate, health } from "@/domain/studio/evaluate";
import { evidence } from "@/domain/studio/evidence";
import { example } from "@/domain/studio/examples";
import { releaseId } from "@/domain/studio/release";
import { study } from "@/domain/studio/study";
import { diagnose } from "@/domain/studio/resolution";
import { inspectTiming } from "@/domain/studio/temporal/agent";
import { replayTimedCase } from "@/domain/studio/temporal/case";
import { activations, conditions, describePoint, monitor, runs } from "@/domain/studio/temporal/monitor";
import { review, timingRecord } from "@/domain/studio/temporal/summary";
import { importTrace, inspectFile, simulationInput, traceFile, traceId } from "@/domain/studio/temporal/telemetry";
import { explain } from "@/domain/studio/temporal/witness";
import { until, extrema } from "@/domain/studio/temporal/window";
import type { TimingRow } from "@/domain/studio/format";

const a=assemble(example("transfers"));
const baseline=evaluate(a,{},false,false,"recurring");
const trace=simulationInput(a,baseline,"fs_"+"1".repeat(64));
const recovery=a.timing![0];
const rising={id:"start",op:"rise",input:"ok"} as const;
const ok={id:"ok",op:"gte",path:"x",limit:0,scale:1,unit:""} as const;
function read(rows:TimingRow[],values:number[],through=values.length-1) {
  return monitor({scope:"",path:"test",inputs:["x"],horizon:0,
    contract:{id:"test",name:"Test",timeUnit:"s",rows:[ok,...rows]}},
    {start:0,dt:1,series:{x:values}},through);
}
const studySpec=(contact:number)=>({exercise:"recurring",axes:[{path:"primary.cooling.pack.contact",values:[contact]}],
  validation:[{"primary.cooling.fan":23}],paired:true});

describe("sampled timing requirements",()=>{
  it("finds repeated deadline misses hidden by six aggregate tests and identifies the deciding observation",()=>{
    expect(a.timing?.map(p=>p.path)).toEqual(["recovery","interlock","primary.ceiling","reserve.ceiling"]);
    expect(baseline).toMatchObject({tested:10,passed:9});
    expect(baseline.readings.every(r=>r.pass!==false)).toBe(true);
    expect(health(baseline).ok).toBe(false);
    expect(health(baseline,"primary").ok).toBe(true);
    const t=monitor(recovery,trace,1200);
    expect(review(t)).toMatchObject({status:"fail",failures:2,activated:3,critical:483,counts:[3]});
    const all=activations(t);
    expect(all.items.map(r=>[r.tick,r.due,r.observed,r.state])).toEqual([
      [403,483,490,"fail"],[671,751,745,"pass"],[865,945,948,"fail"]
    ]);
    expect(all.items[0].late).toBeCloseTo(.175);
    expect(all.items[2].late).toBeCloseTo(.075);
    expect(activations(t,"response",1,1)).toEqual({total:3,next:2,items:[all.items[1]]});
    expect(activations(t,undefined,4,2)).toEqual({total:3,items:[]});
    expect(explain(t).map(r=>r.tick)).toEqual([0,403,403,483]);
    expect(explain(t).at(-1)).toMatchObject({path:"primary.cooling.pack.coil.temperature",limit:313,unit:"k"});
    expect(explain(t).at(-1)?.value).toBeCloseTo(313.20043008);
    expect(explain(t,"response",671)[0].state).toBe("pass");
    expect(runs(t.root)[0]).toMatchObject({start:0,state:"fail"});
  });

  it("does not look beyond the requested prefix and never treats an inactive implication as tested",()=>{
    const t=monitor(recovery,trace,482);
    expect(review(t)).toMatchObject({status:"open",activated:1,failures:0});
    const early=activations(t);
    expect(early.items[0]).toEqual({row:"response",state:"open",tick:403,time:403*.025,due:483});
    expect(explain(t,"response",403,"high").at(-1)).toMatchObject({pending:true,tick:483});
    expect(activations(monitor(recovery,trace,483)).items[0]).toMatchObject({state:"fail",due:483});
    expect(evaluate(a).timing?.[0].status).toBe("untested");
    expect(()=>explain(t,"response",483)).toThrow(/observed/);
    expect(()=>monitor(recovery,trace,1201)).toThrow(/Missing samples/);
    const none=read([rising,{id:"response",op:"implies",left:"start",right:"ok"},
      {id:"restricted",op:"always",input:"response",from:0,to:1}],[-1,-1,2]);
    expect(conditions(none)).toEqual([{id:"response",activated:0,pending:0,failed:0,open:0}]);
    expect(review(none).status).toBe("untested");
  });

  it("tracks strict negated boundaries through OR, conjunction, JSON transport and unknown future",()=>{
    const inverse=read([{id:"reverse",op:"not",input:"ok"}],[0]);
    expect(describePoint(inverse.root,0)).toEqual({state:"fail",low:-0,high:-0});
    expect(timingRecord(review(inverse)).slice(4,6)).toEqual(["-0","-0"]);
    const rows:TimingRow[]=[{id:"future",op:"always",input:"ok",from:1,to:3},
      {id:"reverse",op:"not",input:"future"},{id:"either",op:"or",left:"reverse",right:"ok"}];
    expect(review(read(rows,[0])).status).toBe("pass");
    expect(review(read([...rows,{id:"both",op:"and",left:"reverse",right:"either"}],[0])).status).toBe("open");
    const init=read([rising],[0,1,-1,0,1]);
    expect(runs(init.root).map(v=>v.state)).toEqual(["pass","fail","pass","fail"]);
    expect(conditions(read([{id:"after",op:"eventually",input:"ok",from:1,to:4},
      {id:"when",op:"implies",left:"after",right:"ok"}],[-2]))[0].pending).toBe(1);
  });

  it("requires an uninterrupted hold before a bounded discharge, including the waiting period",()=>{
    const l=new Float64Array([1,-1,1,1]), r=new Float64Array([-1,1,1,-1]);
    expect(until(l,r,1,3,Infinity)[0]).toBe(1);
    expect(until(l,r,2,3,Infinity)[0]).toBe(-1);
    expect(until(l,r,0,0,-Infinity)[1]).toBe(1);
    expect(until(l,r,1e8,1e9,Infinity)[0]).toBe(-1);
    expect(extrema(r,1e8,1e9,false,-Infinity)[0]).toBe(-Infinity);
    const rows:TimingRow[]=[rising,{id:"off",op:"not",input:"ok"},
      {id:"hold",op:"until",left:"ok",right:"off",from:2,to:4},
      {id:"when",op:"implies",left:"start",right:"hold"}];
    const test=read(rows,[1,-1,-1,1,1]);
    expect(activations(test).items[0]).toMatchObject({state:"fail",interrupted:1,due:4});
    expect(explain(test).at(-1)).toMatchObject({tick:1,value:-1});
  });

  it("retains relative contracts through reuse, local editing and extraction",()=>{
    const ceiling=a.timing![2].contract;
    const value={...ceiling,name:"Tighter limit",rows:ceiling.rows.map(r=>"limit" in r ? {...r,limit:309}:r)};
    const local=assemble(editDefinition(a,"primary",[{op:"contract",value}],true));
    const shared=assemble(editDefinition(a,"primary",[{op:"contract",value}]));
    expect(local.timing?.filter(p=>p.contract.name===value.name)).toHaveLength(1);
    expect(shared.timing?.filter(p=>p.contract.name===value.name)).toHaveLength(2);
    expect(assemble(extract(local,"primary")).timing?.[0]).toMatchObject({path:"ceiling",contract:value});
    expect(assemble(editDefinition(local,"primary",[{op:"uncheck",id:"ceiling"}])).timing).toHaveLength(3);
    expect(a.timing![2].contract.name).not.toBe(value.name);
  });

  it("rejects unknown signals, unit drift, unused or cyclic rows and empty clock intervals",()=>{
    const original=recovery.contract;
    const replace=(rows:TimingRow[])=>assemble(editDefinition(a,"",[{op:"contract",value:{...original,rows}}]));
    const signal={...ok,path:"selector",unit:"1"};
    expect(()=>replace([{...signal,path:"unavailable"}])).toThrow(/signal/);
    expect(()=>replace([{...signal,unit:"s"}])).toThrow(/unit/);
    expect(()=>replace([signal,signal])).toThrow(/distinct/);
    expect(()=>replace([signal,{...signal,id:"extra"}])).toThrow(/final rule/);
    expect(()=>replace([rising,signal])).toThrow(/before/);
    expect(()=>replace([signal,{op:"always",id:"short",input:signal.id,from:.005,to:.01}])).toThrow(/sample/);
    expect(()=>replace([{...signal,scale:0}])).toThrow();
  });

  it("pins local recorded prefixes to the source, path, origin, units and observed values only",async()=>{
    const input={...trace,source:await releaseId(a.book)};
    const file=traceFile(a,input,530);
    expect(file.signals.length).toBe(3);
    const fromFile=await importTrace(a,JSON.stringify(file));
    const digest=await traceId(a,input,501);
    expect(await traceId(a,fromFile,501)).toBe(digest);
    const row=file.signals[0];
    row.values[502]++;
    expect(await traceId(a,await inspectFile(a,file),501)).toBe(digest);
    row.values[500]++;
    expect(await traceId(a,await inspectFile(a,file),501)).not.toBe(digest);
    const observed={...file,origin:"measured" as const};
    expect(await traceId(a,await inspectFile(a,observed),501)).not.toBe(await traceId(a,await inspectFile(a,file),501));
    for (const invalid of [{...file,source:trace.source},{...file,extra:true},{...file,dt:.5},
      {...file,signals:[row,...file.signals.slice(0,-1)]},
      {...file,signals:[{...row,unit:"bad"},...file.signals.slice(1)]},
      {...file,signals:[{...row,values:[1,2]},...file.signals.slice(1)]}])
      await expect(inspectFile(a,invalid)).rejects.toThrow();
    await expect(importTrace(a,"0".repeat(4*1024*1024+1))).rejects.toThrow(/4 MiB/);
    await expect(inspectTiming(a,{exercise:"recurring",timing:{trace:observed}})).rejects.toThrow(/separate/);
    await expect(inspectTiming(a,{timing:{trace:observed,through:501,expected:digest}})).rejects.toThrow(/New timing evidence/);
    expect(await inspectTiming(a,{timing:{trace:observed,through:501}})).toMatchObject({through:501,origin:"measured"});
  });

  it("withholds confirmation after losing exposure and rejects altered replay records",async()=>{
    const s=study(a,studySpec(13));
    expect(s).toMatchObject({selected:1,improved:true,safe:true,confirmed:false});
    expect(s.reducedTiming).toHaveLength(6);
    const n=s.trials.findIndex(c=>c.phase==="validation" && c.candidate===1);
    const {model,result}=replayTimedCase(a,s,n);
    expect(result.timing?.map(r=>r.activated)).toEqual([3,2,0,0]);
    const design=s.trials.findIndex(c=>c.phase==="design" && c.candidate===1);
    expect(replayTimedCase(a,s,design).result.timing?.[0]).toMatchObject({status:"pass",activated:2});
    await expect(inspectTiming(model,{timing:{finer:true}},result)).rejects.toThrow(/Recorded cases/);
    const fine=s.trials.findIndex(c=>c.phase==="finer" && c.candidate===1);
    expect(replayTimedCase(a,s,fine).result.run.dt).toBe(.0125);
    s.trials[n].timing![0][2]=100;
    expect(()=>replayTimedCase(a,s,n)).toThrow(/did not reproduce/);
  },20000);

  it("confirms an observed improvement on both clocks with reserved data and exports anonymous timing evidence",async()=>{
    const s=study(a,studySpec(14));
    expect(s).toMatchObject({selected:1,confirmed:true});
    expect(s.reducedTiming).toBeUndefined();
    const i=s.trials.findIndex(r=>r.phase==="validation" && r.candidate===1);
    expect(diagnose(a,s,i).timing).toMatchObject({total:4,missed:0});
    const packet=await evidence(a,baseline,s);
    expect(packet).toMatchObject({format:"fabric1.evidence.v7",timing:{base:"fabric1.evidence.v3"}});
    expect(packet.cases[0].timing).toEqual(s.trials[0].timing);
    expect(JSON.stringify(packet)).not.toMatch(/primary|reserve_on|interlock|recovery|cooling|ceiling|temperature/);
  },20000);
});
