// @vitest-environment node
import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {applySettings,extract} from "@/domain/studio/composition";
import {editDefinition} from "@/domain/studio/editing";
import {heatLoop,heatLimits} from "@/domain/studio/examples/heat-loop";
import {book,component,stock,flow,constant,mount,input,read,outside,wire,carry} from "@/domain/studio/examples/helpers";
import {twinTanks} from "@/domain/studio/examples/tanks";
import {evaluate} from "@/domain/studio/evaluate";
import {checkLimits,conditionValues} from "@/domain/studio/invariance/solve";
import {inherited} from "@/domain/studio/invariance/declarations";
import {replayLimit} from "@/domain/studio/invariance/replay";
import {decimal,one,Q,zero} from "@/domain/studio/invariance/fraction";

const heat=()=>assemble(heatLoop());
const run=(pump:number,ambient=4)=>{
  const a=heat(),{spec}=inherited(a);
  spec.settings.pump=pump;
  spec.inputs.find(i=>i.path==="ambient")!.hi=ambient;
  return checkLimits(a,spec);
};

it("rechecks a replay file, rejects edited inputs and checks the new release independently",async()=>{
  const {resolve,pin,restore,proposed}=await import("@/domain/studio/invariance/record");
  const a=heat(),r=resolve(a,undefined,1.2);
  const f=await pin(a,r.result);
  const read=(v:unknown)=>restore(a,JSON.stringify(v));
  expect((await read(f)).result.status).toBe("holds");
  for(const edit of [{external_action_authorized:true},{inherited:false},{source:"fs_"+"0".repeat(64)},
    {spec:{...f.spec,inputs:[]}},{spec:{...f.spec,settings:{pump:1.3}}},{expected:"fo_"+"0".repeat(64)}])
    await expect(read({...f,...edit})).rejects.toThrow();
  const next=await proposed(a,{expected:f.expected,value:1.2});
  expect(next.controls.get("pump")).toBe(1.2);
  expect(a.controls.get("pump")).toBe(1.5);
  await expect(restore(next,JSON.stringify(f))).rejects.toThrow(/version/);
  await expect(proposed(a,{expected:f.expected,value:1.21})).rejects.toThrow(/exact value/);
});

describe("Operating limits for systems of systems",()=>{
  it("finds a shared loop failure absent from the nominal simulation",()=>{
    const a=heat(),result=evaluate(a),r=run(1.5);
    expect(result.readings.every(k=>k.pass)).toBe(true);
    expect(r).toMatchObject({status:"outside",invariant:false,initial:true,outputs:true,
      failures:["rate/coolant/upper"],work:{globalCorners:"256"}});
    const q=r.rows.find(k=>k.id===r.failures[0])!;
    expect(String(q.worst.margin)).toBe("-9");
    expect(q.support).toHaveLength(6);
    expect(String(q.worst.m)).toBe("-54");
    expect(conditionValues(r,q).coolant.toString()).toEqual("48");
    const bad=replayLimit(a,r,q);
    expect(bad.agrees).toBe(true);expect(bad.extreme).toBeCloseTo(48.3685778,6);
    expect(bad.first).toBeGreaterThan(0);expect(bad.drift).toBeLessThan(1e-8);
    const ok=replayLimit(a,r,q,1.2);
    expect(ok.margin).toBeCloseTo(7.2,10);expect(ok.first).toBeNull();
    expect(()=>replayLimit(a,r,q,4)).toThrow(/setting/);
  });
  it("resolves both ends, including exact ties and an empty window",()=>{
    const r=run(1.2);
    expect(r.status).toBe("holds");
    expect(JSON.parse(JSON.stringify(r.window))).toMatchObject({lo:"9/8",hi:"4/3",chosen:"6/5",possible:true,
      lower:["rate/hall.east.heat/upper"],upper:["rate/coolant/upper"]});
    expect(String(r.euler.ceiling)).toBe("20/63");
    expect(run(1.125).status).toBe("holds");
    expect(run(1.1249999999999998).invariant).toBe(false);
    expect(run(1.3333333333333333).invariant).toBe(true);
    expect(run(1.3333333333333335).invariant).toBe(false);
    const hot=run(1.2,5.5);
    expect(JSON.parse(JSON.stringify(hot.window))).toMatchObject({lo:"9/8",hi:"13/12",possible:false});
    expect(hot.window?.chosen).toBeUndefined();
    const fixed=run(1.125,5.25);
    expect(fixed.window?.chosen?.toString()).toBe("9/8");
  });
  it("rechecks settings on the installed system and all initial conditions",()=>{
    const a=heat();
    const saved=assemble(applySettings(a,{pump:1.2}));
    const {spec,declarations}=inherited(saved);
    expect(declarations.filter(t=>t.definition==="rack")).toHaveLength(4);
    expect(extract(saved,"hall.east").definitions[0].operating?.inputs?.[0].path).toBe("efficiency");
    const check=checkLimits(saved,spec);
    expect(check.status).toBe("holds");
    for(const row of check.rows)expect(replayLimit(saved,check,row).agrees,row.id).toBe(true);
    expect(inherited(a).spec.settings).toEqual({});
    const changed=heatLoop();
    const tank=changed.definitions[0].parts.find(n=>n.id==="coolant")!;
    if(tank.kind==="stock")tank.initial="49";
    const b=assemble(changed);
    const r=checkLimits(b,{...heatLimits,settings:{pump:1.2}});
    expect(r).toMatchObject({status:"outside",invariant:true,initial:false,failures:["initial/coolant/upper"]});
    expect(r.window?.possible).toBe(false);
    expect(r.window?.contradictions).toContain("initial/coolant/upper");
  });
  it("checks a driven component assumption without shrinking the external domain",()=>{
    const child=component("team","Team","A bound on the admitted work",[
      constant("offered","Offered",1,"job/hour"),stock("queue","Queue",2,"job"),
      constant("rate","Rate",2,"1/hour"),outside(),flow("inflow","Arrivals","offered","job/hour"),
      flow("serve","Departures","rate * queue","job/hour")],
      [...carry("outside","inflow","queue"),...carry("queue","serve","outside")],[input("offered","Offered")]);
    child.operating={stocks:[{path:"queue",lo:0,hi:10}],inputs:[{path:"offered",lo:0,hi:8}]};
    const hub=component("support","Support","Two copies",[
      constant("demand","Demand",3,"job/hour"),mount("alpha","Alpha","team"),mount("beta","Beta","team"),
      read("less","Half volume","demand / 2","job/hour")],
      [wire("demand","alpha.offered"),wire("less","beta.offered")]);
    hub.operating={inputs:[{path:"demand",lo:2,hi:12}]};
    const a=assemble(book(2,.05,"hour",hub,child)),{spec,declarations}=inherited(a);
    expect(spec.inputs.map(t=>t.path)).toEqual(["demand"]);
    expect(declarations.filter(k=>k.connected)).toHaveLength(2);
    const r=checkLimits(a,spec);
    expect(r).toMatchObject({initial:true,invariant:true,outputs:false,failures:["output/alpha.offered/upper"]});
    const changed=assemble(editDefinition(a,"alpha",[{op:"operating",value:{...child.operating,inputs:[{path:"offered",lo:0,hi:12}]}}],true));
    expect(checkLimits(changed,inherited(changed).spec).status).toBe("holds");
    expect(inherited(changed).spec.outputs.map(x=>x.hi).sort((x,y)=>x-y)).toEqual([8,12]);
  });
  it("does not turn omitted, invalid or unsupported math into a certificate",()=>{
    const a=heat();
    for(const bad of [{stocks:[]},{stocks:heatLimits.stocks.slice(1)},{inputs:[heatLimits.stocks[0]]},
      {tune:{...heatLimits.tune,lo:1.6}},{settings:{missing:2}},{settings:{pump:Infinity}},{confirmed:true}])
      expect(()=>checkLimits(a,{...heatLimits,...bad})).toThrow();
    const s=heatLoop(),part=s.definitions[0].parts.find(x=>x.id==="east")!;
    if(part.kind==="flow")part.equation="pump * "+part.equation;
    expect(()=>checkLimits(assemble(s),heatLimits)).toThrow(/itself/);
    if(part.kind==="flow")part.equation="hall.east_gain * (hall.east_rise - temperature) / pump";
    expect(()=>checkLimits(assemble(s),heatLimits)).toThrow(/divisor/);
  });
  it("handles exact decimal arithmetic, including negative exponents and signs",()=>{
    expect(String(decimal(0.1).plus(decimal(.2)))).toBe("3/10");
    expect(decimal(-.125).over(decimal(-.5)).cmp(new Q(1n,4n))).toBe(0);
    expect(decimal(1e-12).times(decimal(1e12)).cmp(one)).toBe(0);
    expect(()=>one.over(zero)).toThrow();
    expect(()=>decimal(1e300)).toThrow();
  });
  it("checks an existing unmodified balancing system",()=>{
    const a=assemble(twinTanks());
    const r=checkLimits(a,{stocks:["east.volume","west.volume","header"].map(path=>({path,lo:95,hi:105}))});
    expect(r.status).toBe("holds");
    expect(r.window).toBeUndefined();
  });
});
