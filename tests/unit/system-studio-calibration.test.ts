// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { coolingBench } from "@/domain/studio/calibration/bench";
import { compareSignals, fitFacts } from "@/domain/studio/calibration/profile";
import { example } from "@/domain/studio/examples";
import { materialize, study } from "@/domain/studio/study";
import { engineFor, recheck, summarizeStudy } from "@/domain/studio/ledger";
import { snapshot } from "@/domain/studio/release";
import { diagnose } from "@/domain/studio/resolution";
import { compareSteps } from "@/domain/studio/pairs";

const rack=()=>assemble(example("cooling"));
describe("calibration with paired operating conditions",()=>{
  it("recovers physical parameters, isolates the holdout and shows signed signal traces",()=>{
    const a=rack(),s=study(a,coolingBench());
    expect(engineFor(s.spec)).toBe("fabric1.calibration.v1");
    expect(s).toMatchObject({confirmed:true,selected:4,improved:true,comparison:{regressions:[],uncertain:[]}});
    expect(s.trials).toHaveLength(58);
    expect(s.fit?.admissible).toEqual([4]);
    expect(s.fit?.ranges).toEqual([{path:"rack.body.capacity",min:.8,max:.8,distinct:1},{path:"loop.transfer",min:2,max:2,distinct:1}]);
    expect(fitFacts(s.fit!,s.selected)).toMatchObject({training:66,reserved:22,admissible:1,folds:3,stable:3,transferred:3});
    expect(new Set(s.trials.filter(t=>t.phase==="validation").map(t=>t.candidate))).toEqual(new Set([0,4]));
    const row=s.trials.at(-1)!;
    expect(row.pair?.ok).toBe(true);
    expect(row.fit?.missed).toBe(0);
    expect(row.fit?.rmse).toBeCloseTo(.246397,5);
    const sensors=compareSignals(s.spec,row);
    expect(sensors[0].rmse).toBeCloseTo(.07350,4);
    expect(sensors[1].bias).toBeCloseTo(.008867,5);
    for(const {samples,tolerance} of sensors) for(const x of samples) {
      expect(x.error).toBe(x.observed-x.prediction);
      expect(x.standard).toBe(x.error/tolerance);
      expect(x.ok).toBe(true);
    }
    const next=assemble(materialize(a,s.candidates[s.selected]));
    expect(next.controls.get("rack.body.capacity")).toBe(.8);
    expect(next.controls.get("loop.transfer")).toBe(2);
    expect(a.controls.get("rack.body.capacity")).toBe(.6);
  });

  it("does not let reserved values influence fitting, admissible ranges or the fold tests",()=>{
    const a=rack(),one=coolingBench(),two=coolingBench();
    for(const r of two.calibration!.traces.at(-1)!) r[1]+=20;
    const good=study(a,one),bad=study(a,two);
    expect(bad.fit).toEqual(good.fit);
    expect(bad.selected).toBe(good.selected);
    expect(bad.confirmed).toBe(false);
    expect(bad.safe).toBe(false);
    expect(bad.trials.at(-1)?.fit?.missed).toBe(11);
    expect(bad.comparison?.regressions).toEqual([0]);
    const missing={...one,calibration:{...one.calibration!,traces:one.calibration!.traces.slice(0,3)},validation:[]};
    const result=study(a,missing);
    expect(result.selected).toBe(4);
    expect(result.confirmed).toBe(false);
  });

  it("identifies indistinguishable parameters and preserves the baseline for an exact tie",()=>{
    const spec=coolingBench();
    spec.calibration!.traces=spec.calibration!.traces.map(()=>[[0,293.15,0]]);
    const result=study(rack(),spec);
    expect(result).toMatchObject({selected:0,safe:true,confirmed:false});
    expect(result.fit?.admissible).toHaveLength(9);
    expect(result.fit?.ranges[0]).toMatchObject({distinct:3,min:.6,max:1});
    expect(result.fit?.ranges[1]).toMatchObject({distinct:3,min:1.6,max:2.4});
  });

  it("compares numerical drift in fractions of a signal tolerance, even for a nearly perfect fit",()=>{
    const a=rack(),s=study(a,coolingBench()),x=s.trials.at(-1)!;
    const changed=structuredClone(x);
    changed.fit!.predicted[3]+=.015;
    expect(compareSteps(x,changed,s.spec,0)).toMatchObject({ok:false,reasons:["drift"],signal:{index:3}});
    const third=diagnose(a,s,s.trials.length-1);
    expect(third.original.signal).toEqual(x.pair?.signal);
    expect(third.refined.ok).toBe(true);
    expect(third.refined.signal!.drift).toBeLessThan(third.original.signal!.drift);
  });

  it("rejects mismatched clocks, dimensions, malformed samples and coincident conditions",()=>{
    const a=rack();
    const attempt=(change:(c:NonNullable<ReturnType<typeof coolingBench>["calibration"]>)=>void)=>{
      const spec=coolingBench();
      change(spec.calibration!);
      expect(()=>study(a,spec)).toThrow();
    };
    attempt(c=>{c.timeUnit="min";});
    attempt(c=>{c.channels[0].unit="c";});
    attempt(c=>{c.channels[0].path="loop.transfer";});
    attempt(c=>{c.channels[0]=c.channels[1];});
    attempt(c=>{c.channels[1].tolerance=0;});
    attempt(c=>{c.traces[0][0][0]=.021;});
    attempt(c=>{c.traces[0][0][0]=.1;});
    attempt(c=>{c.traces[1][0].pop();});
    attempt(c=>{c.traces.pop();});
    attempt(c=>{c.traces[1][1][2]=Infinity;});
    attempt(c=>{c.traces[1].at(-1)![0]=2.1;});
    const spec=coolingBench();
    expect(()=>study(a,{...spec,validation:[{}]})).toThrow(/distinct/);
    expect(()=>study(a,{...spec,objective:{reading:0,direction:"min"}})).toThrow(/fixed structure/);
    expect(()=>study(a,{...spec,paired:false})).toThrow(/both time steps/);
    expect(()=>study(a,{...spec,axes:[]})).toThrow(/parameter/);
  });

  it("rechecks the actual predictions and fold assignments",async()=>{
    const a=rack(),source=await snapshot(a),s=study(a,coolingBench());
    const {record}=await summarizeStudy("wa",source.id,a,s);
    expect(await recheck("wa",source,record)).toMatchObject({status:"matched",cases:58});
    record.study.trials[2].fit!.predicted[1]+=1;
    record.study.fit!.folds[0].selected=0;
    const changed=await recheck("wa",source,record);
    expect(changed).toMatchObject({status:"different",first:2,differences:1});
    expect(changed.issues).toEqual(expect.arrayContaining(["fit","cases"]));
  });
});

it("imports a sensor table only for the declared operating conditions, units and order",async()=>{
  const {parseTraces,traceText}=await import("@/domain/studio/calibration/table");
  const fit=coolingBench().calibration!;
  const src=traceText(fit,3),parse=(text:string)=>parseTraces(text,fit,3,1);
  expect(parse(src)).toEqual(fit.traces);
  expect(parse("\ufeff"+src.replaceAll(",","\t").replaceAll("\n","\r\n"))).toEqual(fit.traces);
  expect(()=>parse(src.replace("outlet[k]","outlet[c]"))).toThrow(/header/);
  expect(()=>parse(src.replace("D2,","V2,"))).toThrow(/Unknown case/);
  expect(()=>parse(src.replace("D3,0.05","D3,=A1"))).toThrow(/numeric/);
  expect(()=>parse(src.replace("D1,0.05","D1,"))).toThrow(/numeric/);
  expect(()=>parse(src.split("V1,")[0])).toThrow(/V1/);
});

it("refuses to count a copied trace as fresh evidence even at a different load",()=>{
  const spec=coolingBench();
  spec.validation=[{load:20.001,speed:1}];
  spec.calibration!.traces[3]=structuredClone(spec.calibration!.traces[0]);
  spec.calibration!.traces[3][0][0]+=1e-12;
  const s=study(rack(),spec);
  expect(s).toMatchObject({safe:true,selected:4,confirmed:false,comparison:{regressions:[],uncertain:[],repeatedTraces:[0]}});
  expect(s.trials.at(-1)?.pair?.ok).toBe(true);
  const double=coolingBench();
  double.validation!.push({load:38.001,speed:.9});
  double.calibration!.traces.push(structuredClone(double.calibration!.traces[3]));
  expect(study(rack(),double)).toMatchObject({safe:true,confirmed:false,comparison:{repeatedTraces:[0,1]}});
});

it("round-trips a machine-readable header for labels with punctuation",async()=>{
  const {parseTraces,traceText}=await import("@/domain/studio/calibration/table");
  const c=coolingBench().calibration!;
  c.channels[0].unit='strain [%], "gauge"';
  const src=traceText(c,3);
  expect(src.split("\n")[0].split(",")).toHaveLength(4);
  expect(parseTraces(src,c,3,1)).toEqual(c.traces);
});
