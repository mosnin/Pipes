import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {evaluate} from "@/domain/studio/evaluate";
import {example} from "@/domain/studio/examples";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {book,component,constant,measure,read} from "@/domain/studio/examples/helpers";
import {inspectSensitivity,saveSensitivity} from "@/domain/studio/adjoint/agent";
import {review} from "@/domain/studio/adjoint/review";
import {timeline,type Choice} from "@/domain/studio/adjoint/selection";
import {BOUNDS} from "@/domain/studio/format";
import {applySettings} from "@/domain/studio/composition";

describe("operator and agent sensitivity review",()=>{
  it("keeps installed overrides, exposes cancellation and moves each occurrence by the same amount",async()=>{
    const original=assemble(example("tanks"));
    const a=assemble(applySettings(original,{"west.initial_volume":96}));
    const target={path:"header",reading:"end"};
    const request={target,together:true,setting:"west.initial_volume",change:.25};
    const {report:r,book}=await review(a,request);
    expect(r.selected).toMatchObject({copies:2,low:96,high:100});
    expect(r.members.map(x=>x.value).sort((a,b)=>a-b)).toEqual([96,100]);
    expect(r.selected.slope).toBeCloseTo(r.members[0].slope+r.members[1].slope,12);
    expect(r.steps.initial).toBeCloseTo(r.selected.slope,12);
    expect(r.steps.windows).toHaveLength(0);
    expect(r.trial?.forecast).toBeCloseTo(r.trial!.cases[0].after,9);
    expect(r.trial?.blocked).toBeUndefined();
    const after=assemble(book!);
    expect(evaluate(after).run.series["west.volume"][0]).toBe(96.25);
    expect(evaluate(after).run.series["east.volume"][0]).toBe(100.25);
    expect(evaluate(a).run.series["west.volume"][0]).toBe(96);
    expect(book!.definitions[1]).toEqual(a.book.definitions[1]);
    const {report:one,book:single}=await review(a,{...request,together:false});
    expect(one.selected.slope).toBeCloseTo(r.selected.slope/2,10);
    expect(evaluate(assemble(single!)).run.series["east.volume"][0]).toBe(100);
    expect(await saveSensitivity(a,{request,expected:r.expected})).toEqual(book);
    await expect(saveSensitivity(a,{request:{...request,together:false},expected:r.expected})).rejects.toThrow(/changed/);
    await expect(saveSensitivity(original,{request,expected:r.expected})).rejects.toThrow(/changed/);
  });
  it("reports the two one-sided slopes at a tied maximum instead of hiding the offset",async()=>{
    const a=assemble(example("tanks"));
    const {report:r}=await review(a,{target:0,together:true,setting:"east.initial_volume"});
    expect(r.original.ties).toBe(320);
    expect(r.original.at).toBe(0);
    expect(r.selected.slope).toBe(0);
    expect(r.check.status).toBe("disagreement");
    expect(r.check.pairs.every(p=>p.moved&&p.left===0&&p.right>.5&&p.right<.52)).toBe(true);
  });
  it("keeps absolute effects and separate signs for a zero setting",async()=>{
    const a=assemble(book(4,.025,"s",component("phase","Phase","Changes sign near the middle.",[
      constant("shift","Amplitude",0),constant("fade","Frequency",1,"1/s"),read("signal","Signal","shift * sin(.05 + fade * time)")],
      [],[],[measure("Mean","signal","mean")])));
    const {report:r}=await review(a,{setting:"shift"});
    expect(r.selected.reference).toBeNull();
    expect(r.selected.slope).toBeCloseTo((Math.cos(.05)-Math.cos(4.05))/4,4);
    expect(r.steps.windows).toHaveLength(32);
    expect(r.steps.windows.some(x=>x.negative<0&&x.positive>0)).toBe(true);
    expect(r.steps.mass).toBeGreaterThan(Math.abs(r.selected.slope));
    expect(r.check.status).toBe("matched");
  });
  it("keeps equal and opposite contributions at the same instant",()=>{
    const selection:Choice={
      summary:{key:"pair.x",path:"left.x",name:"Value",unit:"1",low:1,high:1,copies:2,slope:0,integer:false,scale:1,reference:0},
      items:["left","right"].map((path,i)=>({path:path+".x",value:1,slope:i?-3:3,initial:i?-2:2,signal:new Float64Array([0,i?-1:1,0])}))
    };
    expect(timeline(selection,[0,1,2])).toMatchObject({
      initial:0,initialPositive:2,initialNegative:-2,mass:6,gap:0,
      windows:[{from:1,to:1,positive:1,negative:-1,net:0}]
    });
  });
  it("distinguishes the discrete resource response and verifies capacity",async()=>{
    const a=assemble(regionalGrid(1,1));
    const setting="zone1.site1.alpha.north.load";
    const {report:r}=await review(a,{setting,together:true,change:.5});
    expect(r.selected).toMatchObject({integer:true,copies:6});
    expect(r.check.status).toBe("discrete");
    expect(r.trial?.blocked).toMatch(/whole-number/);
    const {book,report:b}=await review(a,{setting,together:true,change:40});
    expect(book).toBeUndefined();
    expect(b.trial?.blocked).toMatch(/resource|Missed|capacity/);
  });
  it("blocks a peak-current fix that loses tracking and checks all eight replays",async()=>{
    const a=assemble(example("drive"));
    const request={setting:"control.regulator.kp",change:-.08};
    const {report:r,book}=await review(a,request);
    expect(r.goal.variable).toBe("motor.armature.current");
    expect(r.reading).toBeCloseTo(64.01923,5);
    expect(r.selected.slope).toBeCloseTo(122.213818,5);
    expect(r.refined?.slope).toBeCloseTo(118.432718,5);
    expect(r.original.notices.some(x=>x.kind==="gate")).toBe(true);
    expect(r.check.status).toBe("matched");
    expect(r.trial?.cases).toHaveLength(8);
    expect(r.trial?.cases[0].after).toBeCloseTo(55.2923,4);
    expect(r.trial?.cases[0]).toMatchObject({previous:3,passed:3,met:1,lost:1,
      findings:[{goal:9,status:"lost"},{goal:10,status:"met"}]});
    const details=await inspectSensitivity(a,{request,expected:r.expected,show:"findings"},0,2);
    expect(details).toMatchObject({next:2,rows:[
      {case:0,goal:9,status:"lost",path:"control.error_abs",max:2},
      {case:0,goal:10,status:"met",path:"motor.armature.current",max:56}
    ]});
    expect(r.trial?.blocked).toContain("Tracking error");
    expect(r.draft).toBeUndefined();
    expect(book).toBeUndefined();
    await expect(inspectSensitivity(a,{request,expected:r.expected,show:"patch"})).rejects.toThrow(/Tracking error/);
    await expect(saveSensitivity(a,{request,expected:r.expected})).rejects.toThrow(/Tracking error/);
  },60000);
  it("reproduces an approved nominal change and its half step exactly",async()=>{
    const a=assemble(example("compute"));
    const request={setting:"pool.base",change:.05};
    const {report:r,book}=await review(a,request);
    expect(book).toBeDefined();
    expect(r.trial?.cases).toHaveLength(2);
    expect(r.check.status).toBe("matched");
    expect(r.trial!.cases.every(c=>Math.abs(c.after-25560)<1e-7)).toBe(true);
    const {expected}=r;
    expect(await inspectSensitivity(a,{request,expected,show:"trial"},0,1)).toMatchObject({total:2,next:1});
    const reason=await inspectSensitivity(a,{request,expected,show:"patch"});
    expect(JSON.stringify(reason)).not.toContain("definitions");
    expect(await saveSensitivity(a,{request,expected})).toEqual(book);
    await expect(saveSensitivity(a,{request,expected,book})).rejects.toThrow();
  });
  it("will not validate a change without the full replay budget",async()=>{
    const a=assemble(example("compute"));
    a.work=Math.ceil(BOUNDS.samples*.6);
    const {report:r,book}=await review(a,{setting:"pool.base",change:.001});
    expect(r.skipped).toMatch(/sample budget/);
    expect(r.trial?.blocked).toMatch(/room/);
    expect(book).toBeUndefined();
  });
  it.each([
    {target:-1},{target:999},{target:{path:"header",from:6,until:5}},{target:{path:"header",from:.002,until:.01}},
    {target:{path:"outside"}},{setting:"west.volume"},{setting:"west.__proto__"},{target:"header"},
    {change:0,setting:"rate"},{change:1},{setting:"rate",change:Infinity},{setting:"rate",change:NaN},
    {target:{path:"header",reading:"median"}},{action:"execute"},{target:0,override:{}}
  ])("rejects mixed or invalid requests %#",async request=>{
    await expect(review(assemble(example("tanks")),request)).rejects.toThrow();
  });
});
