import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {evaluate} from "@/domain/studio/evaluate";
import {example} from "@/domain/studio/examples";
import {applySettings} from "@/domain/studio/composition";
import {releaseId} from "@/domain/studio/release";
import {tune} from "@/domain/studio/tuning/search";
import {schema,settingsAt,dimensions,worst} from "@/domain/studio/tuning/bounds";
import {craneStudy,dispatchStudy,driveStudy,exampleStudy,fullLoad,middleLoad,packingStudy} from "@/domain/studio/tuning/examples";
import {direction} from "@/domain/studio/tuning/direction";
import {poll} from "@/domain/studio/tuning/local";
import {exportReview,recheck,reportBytes} from "@/domain/studio/tuning/replay";
import {metrics} from "@/domain/studio/tuning/metrics";
import {inspectTuning,saveTuning} from "@/domain/studio/tuning/agent";

describe("design review exchange",()=>{
  it("restores only the recomputed draft and rejects changes to the results or the system",async()=>{
    const a=assemble(example("packing"));
    const {report,book}=await tune(a,packingStudy);
    const text=exportReview(report);
    const replay=await recheck(a,text);
    expect(replay).toEqual({report,book});
    expect(replay.book).not.toBe(book);
    expect((await recheck(a,JSON.stringify(report,null,2))).report.expected).toBe(report.expected);
    for(const invalid of ["", "null", "{}", text.replace("{",'{"eligible":true,'),
      text.replace("{",'{"edition":"fabric1.tuning.v1",'),JSON.stringify({...report,status:"held"}),
      JSON.stringify({...report,deltas:[99,99]})," ".repeat(reportBytes+1)]){
      await expect(recheck(a,invalid)).rejects.toThrow();
    }
    await expect(recheck(assemble(example("drive")),text)).rejects.toThrow(/revision/);
  });
});

describe("local minimax direction",()=>{
  it("separates five tied planes while the first axis rests on its left wall",()=>{
    const rows=[
      [-6.484375,8.625,14,-13.125,7,10.625],
      [6.4453125,12.75,-7.75,-7.125,-13.5,6.25],
      [1.15625,12,14,-7.625,-6.375,0.25],
      [8.2578125,3.875,0.75,-9.5,10.25,-5.875],
      [-0.12812499999999982,-32.775,-21.0875,37.3625,2.6375,-11.3875],
      [-8.59375,13.25,14.25,14.125,12.375,13],
      [-14.390625,-3.375,11.75,-9.125,5.625,14.25],
      [7.7578125,1.625,12.125,-13.75,5.875,-14.125],
      [1.7734375,-11.375,-10.25,3.875,-15.625,-4.375],
      [-3.359375,-7.375,6.75,13.625,-3.5,-6.875],
      [7.3984375,-6.875,-9.875,13.75,0,-9],
      [6.4453125,5.875,-8.375,-13.125,-14.875,0.25],
      [1.21875,5.5,14.125,5.125,-9.625,-7.375],
      [13.84375,8.5,-14.125,-13.875,11.25,-2.5],
      [14.9296875,14,1.25,0.375,-10.875,-12.625],
      [18.75,12.125,-10.125,-0.5,-2,-10.875],
      [-9.3046875,-0.875,15.25,12.25,-0.375,2.5],
      [-3.7734375,-12.5,6.375,-9.5,-3.5,-7.75],
      [2.671875,-3,-4.125,13,0.625,-2.75],
      [9.1953125,3.875,-5.625,-5.25,-11.25,-8.25],
      [-5.328125,-6.875,-7.75,-14.5,-2.5,9.5],
      [8.0625,8.875,-10.375,-3.75,-11.875,0.5]
    ].map(([offset,...normal])=>({offset,normal}));
    const q=direction(rows,[-.5,-.875,-.125,-.25,-.25],[.125,.875,.25,.125,1]);
    // The average of these five gradients opposes the quadratic
    // penalty at the known minimizer with a residual at the lower wall.
    const point=[-.5,.4375,.0625,-.0625,.6875];
    const force=point.map((x,i)=>.04*x+rows.slice(0,5).reduce((s,r)=>s+r.normal[i]/5,0));
    expect(force[0]).toBeGreaterThan(0);
    for(const x of force.slice(1))expect(Math.abs(x)).toBeLessThan(1e-12);
    expect(q.settled).toBe(true);
    expect(q.pivots).toBeGreaterThan(0);
    expect(q.lower).toBeCloseTo(1.3934375,8);
    expect(q.upper).toBeCloseTo(1.3934375,8);
    for(const [i,x] of point.entries())expect(q.step[i]).toBeCloseTo(x,7);
  });
  it("balances opposing constraints at the unique interior solution",()=>{
    const q=direction([{offset:1,normal:[1]},{offset:2,normal:[-1]}],[-1],[1],1);
    expect(q.settled).toBe(true);
    expect(q.lower).toBeCloseTo(1.625,10);
    expect(q.step[0]).toBeCloseTo(.5,10);
    expect(q.weights[0]).toBeCloseTo(.25,10);
    expect(q.gap).toBeLessThan(1e-8);
  });
  it("clips motion, respects pins and handles duplicate rows",()=>{
    const row={offset:4,normal:[1,-1,4]};
    const q=direction([row,row],[-.2,0,0],[0,.3,0]);
    expect(q.step).toEqual([-.2,.3,0]);
    expect(q.gap).toBeCloseTo(0);
    expect(()=>direction([row],[0],[1])).toThrow();
    expect(()=>direction([{offset:1,normal:[Infinity]}],[0],[1])).toThrow();
  });
  for(const [rows,low,high,exact] of [
    [[[0,1.5,1],[0,7.5,-2.5],[1,-4.5,5],[2,0,-.5],[3,-5.5,0],[2,7,-7.5],[0,-2,-5.5],[0,-1.5,0]],[-1,-.5],[.625,.375],1.8164274691358024],
    [[[-1,3.5,-2],[2,.5,1.5],[3,5.5,6.5],[0,6,-6.5],[0,4.5,5],[1,-4.5,4]],[-.375,-.25],[.125,.375],1.4658625]
  ] as [number[][],number[],number[],number][])it("drops a repeated entering row near a clipped coordinate for "+exact,()=>{
    const q=direction(rows.map(([offset,...normal])=>({offset,normal})),low,high);
    expect(q.lower).toBeCloseTo(exact,6);
    expect(q.upper).toBeCloseTo(exact,6);
    expect(q.settled).toBe(true);
  });
});

describe("tune a nested system",()=>{
  it("combines a family with a shared bottleneck when no single setting helps",async()=>{
    const a=assemble(example("packing")),source=await releaseId(a.book);
    expect(exampleStudy(a)).toEqual(packingStudy);
    const {report:r,book}=await tune(a,packingStudy);
    expect(r.source).toBe(source);
    expect(r.attempts.filter(a=>a.kind==="probe").every(a=>!a.kept)).toBe(true);
    expect(r.attempts.find(a=>a.kept)?.kind).toBe("joint");
    expect(r.axes.map(x=>x.members.length)).toEqual([4,1]);
    expect(r.deltas).toEqual([2.5,4]);
    expect(r.status).toBe("eligible");
    expect(r.validation.findings.map(x=>[x.before,x.after,x.status])).toEqual([[128,160,"met"],[128,160,"met"]]);
    expect(r.draft).toBe(await releaseId(book!));
    expect(await releaseId(a.book)).toBe(source);
    const draft=assemble(book!);
    expect(evaluate(draft).passed).toBe(1);
    expect(draft.controls.get("west.check.limit")).toBe(10.5);
    expect(a.controls.get("west.check.limit")).toBe(8);
    expect(r.used+r.reserved).toBeLessThanOrEqual(r.budget);
  });
  it("keeps each override and never sums one member twice",async()=>{
    const b=assemble(example("packing"));
    const a=assemble(applySettings(b,{"east.pack.limit":7}));
    const axes=dimensions(a,schema.parse(packingStudy));
    expect(settingsAt(axes,[.5,.5]).changes).toMatchObject({"east.pack.limit":9.5,"west.pack.limit":10.5});
    await expect(tune(a,{settings:[...packingStudy.settings,{path:"west.pack.limit",down:0,up:1}]})).rejects.toThrow("only once");
  });
  it("covers every free pair of signs before repeating a block",()=>{
    const a=assemble(example("packing"));
    const first=dimensions(a,schema.parse(packingStudy))[0];
    const moves=poll(Array.from({length:12},()=>({...first,down:1,up:1,scale:1})),Array(12).fill(0),.5);
    for(let j=1;j<12;j++)for(let i=0;i<j;i++){
      const patterns=new Set(moves.filter(d=>d[i]&&d[j]).map(d=>[d[i],d[j]].join(",")));
      expect(patterns.size).toBe(4);
    }
  });
  it("freezes before the payload challenge and requires an independent case after revision",async()=>{
    const a=assemble(example("crane"));
    const start=await tune(a,craneStudy);
    const alternate=await tune(a,{...craneStudy,reserved:[middleLoad]});
    expect(start.report.frozen).toBe(alternate.report.frozen);
    expect(start.report.history).toEqual(alternate.report.history);
    expect(start.report.expected).not.toBe(alternate.report.expected);
    expect(start.report.stop).toBe("met");
    expect(start.report.blocked).toContain("Full load");
    expect(start.book).toBeUndefined();
    expect(start.report.validation.cases.map(x=>x.passed)).toEqual([5,5,4,4]);
    const {report:r,book}=await tune(a,{...craneStudy,design:[fullLoad],reserved:[middleLoad]});
    expect(book).toBeDefined();
    expect(r.frozen).not.toBe(start.report.frozen);
    expect(r.validation.cases.map(x=>x.kind)).toEqual(["base","base","design","design","reserved","reserved"]);
    expect(r.validation.cases.every(x=>x.passed===5&&!x.issue)).toBe(true);
    expect(r.validation.findings).toHaveLength(30);
    expect(r.history.every(h=>h.after<=h.before)).toBe(true);
    expect(r.history.some(h=>h.proof?.pressures.some(x=>x.condition===1))).toBe(true);
    expect(worst(r.final).score).toBeLessThan(0);
    expect(r.used).toBe(2+2*r.attempts.length+r.history.reduce((s,h)=>s+h.slopes,0));
  },90000);
  it("keeps a base miss and its scenario evidence after a bounded controller search",async()=>{
    const {report:r,book}=await tune(assemble(example("drive")),driveStudy);
    expect(r.status).toBe("held");
    expect(r.validation.cases).toHaveLength(8);
    expect(r.used+r.reserved).toBeLessThanOrEqual(r.budget);
    expect(r.validation.cases.some(x=>x.issue)).toBe(true);
    expect(book).toBeUndefined();
  },80000);
  it("reports an original design that meets its limits without claiming to have improved it",async()=>{
    const a=assemble(example("compute")),settings=[{path:"pool.base",down:0,up:.18}];
    const {report,book}=await tune(a,{settings});
    expect(report.status).toBe("unchanged");
    expect(report.attempts).toHaveLength(0);
    expect(book).toBeUndefined();
    const result=await tune(a,{settings,targets:[{goal:0,min:26000}]});
    expect(result.report.status).toBe("eligible");
    expect(assemble(result.book!).goals[0].min).toBe(18000);
    expect(result.report.validation.cases.every(x=>x.passed===3)).toBe(true);
    expect(result.report.final[0].value).toBeGreaterThanOrEqual(26000);
  });
  it("will not relax a requirement, train on a reserved value or change an unauthorized setting",async()=>{
    const a=assemble(example("crane"));
    for(const q of [
      {...craneStudy,targets:[{goal:2,max:.006}]},{...craneStudy,targets:[{goal:2,min:1}]},
      {...craneStudy,targets:[{goal:50,min:0}]},{...craneStudy,design:[{...fullLoad,name:"Also training"}]},
      {...craneStudy,design:[{...fullLoad,name:"Base"}]},
      {...craneStudy,reserved:[{name:"Gain",values:[{path:"gain",value:45}]}]},
      {...craneStudy,settings:[{path:"policy.gain",up:3,down:4}]},
      {...craneStudy,settings:[]},{...craneStudy,rounds:33},{...craneStudy,execute:true}
    ])await expect(tune(a,q)).rejects.toThrow();
    await expect(tune({...a,work:900000},craneStudy)).rejects.toThrow("verification");
  });
  it("pages a minimal review and binds the save recipe to all conditions",async()=>{
    const a=assemble(example("regulator"));
    const request=dispatchStudy;
    const summary=await inspectTuning(a,{request});
    expect(summary).toMatchObject({status:"eligible",misses:0,cases:6});
    const {expected}=summary;
    expect(expected).toMatch(/^ftn_[a-f0-9]{64}$/);
    expect(await inspectTuning(a,{request,expected,show:"cases"},2,2)).toMatchObject({total:6,next:4});
    const {report}=await tune(a,request);
    const packet=metrics(report);
    expect(packet.external_action_authorized).toBe(false);
    expect(JSON.stringify(packet)).not.toContain("Opening surge");
    expect(await inspectTuning(a,{request,expected,show:"tracking"})).toEqual({expected,packet});
    await expect(inspectTuning(a,{request,show:"patch"})).rejects.toThrow("expected");
    const patch=await inspectTuning(a,{request,expected,show:"patch"});
    if(!("patch" in patch))throw Error("missing patch");
    const book=await saveTuning(a,patch.patch.tuning);
    expect(await releaseId(book)).toBe(report.draft);
    await expect(saveTuning(a,{expected,request:{...request,rounds:3}})).rejects.toThrow("changed");
    await expect(saveTuning(a,{expected:"ftn_"+"a".repeat(64),request})).rejects.toThrow("changed");
    await expect(saveTuning(a,{expected,request,settings:{gain:0}})).rejects.toThrow();
  },90000);
});
